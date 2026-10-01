/**
 * Bots act on what a player would know (docs/plan M2 acceptance; the defect register's B1–B5): what a bot SAW and
 * what it only HEARD are different things (sim/bot-memory.ts). It fires — at its foe, blind, suppressing, with a
 * grenade — only at a sight of its own; a sound is a place to go and look at, off by a little, and nobody's.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { blurOf, isSight, type HeardFact } from "../src/sim/bot-memory";
import { BOT } from "../src/sim/bots";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { HEAVY } from "../src/sim/content/arsenal/heavy";
import { makeNoise } from "../src/sim/noise";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { leadAt } from "./bot-fixtures";
import { setBlind } from "./damage-fixtures";
import { addAt, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { ARENA, FIELD, ROOMS } from "./sim-yards";

// Seconds of simulation per test: a machine under load needs longer than the default 5 s.
setDefaultTimeout(60_000);

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const seconds = (n: number): number => n * TICK_DT;

/** The arena (sim-yards.ts): open floor round a block of walls at x 13–18, y 4–8. Human soldiers are spared. */
const arena = (rules: Partial<SimRules> = {}, seed = 5): Sim => new Sim(ARENA, { seed, rules: { godMode: true, botsCrouch: false, ...rules } });
const bot = (sim: Sim, x: number, y: number, o: { aim?: number; primary?: string } = {}): Soldier =>
  addAt(sim, x, y, { team: 1, isBot: true, name: "bot", aim: o.aim ?? 0, ...(o.primary !== undefined ? { primary: o.primary } : {}) });
const shotsBy = (log: readonly Logged[], id: number) => of(log, "shot").filter((e) => e.soldierId === id);
/** A soldier standing still, facing west. */
const still = (s: Soldier) => () => new Map([[s.id, cmd({ aimAngle: Math.PI })]]);

describe("a sound is a place, a little off, and nobody's", () => {
  test("a shot heard out of sight goes into memory as a heard place within its doubt of the muzzle; the farther the ear, the less sure", () => {
    const sim = new Sim(ROOMS, { seed: 3, rules: { godMode: true } });
    // Two bots in the east room, 4 m and 8 m from a shooter behind the wall between the rooms; run a while first, so
    // their hearing has wandered off true.
    const near = bot(sim, 12.5, 2.5);
    const far = bot(sim, 16.5, 3.5);
    const shooter = addAt(sim, 8.5, 2.5, { team: 0, aim: Math.PI });
    const hold = () => new Map([[shooter.id, cmd({ aimAngle: Math.PI })], [near.id, cmd()], [far.id, cmd()]]);
    runTicks(sim, ticks(1.3), hold);
    const log = runTicks(sim, 1, () => new Map([[shooter.id, cmd({ aimAngle: Math.PI, buttons: BUTTON.Fire })], [near.id, cmd()], [far.id, cmd()]]));
    const shot = of(log, "shot")[0]!;
    // (Copies: the memory's own record is rewritten by the next sound.)
    const heard = [near, far].map((b) => ({ ...(leadAt(b) as HeardFact) }));
    for (const [i, b] of [near, far].entries()) {
      const h = heard[i]!;
      const d = Math.hypot(b.x - shot.x, b.y - shot.y);
      expect(isSight(leadAt(b)!)).toBe(false);
      expect(h).toMatchObject({ kind: "shot", at: sim.state.time });
      expect(h.r).toBeCloseTo(blurOf(d), 9);
      expect(Object.keys(h).sort()).toEqual(["at", "kind", "r", "x", "y"]);
      expect(Math.max(Math.abs(h.x - shot.x), Math.abs(h.y - shot.y))).toBeLessThanOrEqual(h.r);
      expect(b.bot).toMatchObject({ mode: "search", targetId: -1 });
      expect(b.bot!.memory.seen).toEqual([]);
    }
    expect(heard[1]!.r).toBeGreaterThan(heard[0]!.r * 1.5);
    // Each ear is off in its own way, and not exactly on the muzzle.
    const off = heard.map((h) => [h.x - shot.x, h.y - shot.y]);
    expect(off[0]).not.toEqual(off[1]);
    expect(Math.hypot(off[1]![0]!, off[1]![1]!)).toBeGreaterThan(0.01);
    // A moment later, another shot from the same spot: heard at nearly the same place (its hearing wanders slowly).
    runTicks(sim, ticks(0.25), hold);
    runTicks(sim, 1, () => new Map([[shooter.id, cmd({ aimAngle: Math.PI, buttons: BUTTON.Fire })], [near.id, cmd()], [far.id, cmd()]]));
    const again = leadAt(far) as HeardFact;
    expect(again.at).toBe(sim.state.time);
    expect(Math.hypot(again.x - heard[1]!.x, again.y - heard[1]!.y)).toBeLessThan(again.r * 0.5);
  });

  test("it goes to look, finds nothing, and gives up: a search times out", () => {
    const sim = arena();
    const b = bot(sim, 5.5, 2.5);
    const foe = addAt(sim, 22.5, 6.5, { team: 0, aim: Math.PI });
    runTicks(sim, 1, still(foe));
    makeNoise(sim, { x: 9.5, y: 10.5, reach: 12, by: foe.id, source: "test-clack" });
    expect(b.bot!.mode).toBe("search");
    const lead = leadAt(b)!;
    let nearest = Infinity;
    let searched = 0;
    for (let i = 0; i < ticks(BOT.searchTime + 3) && b.bot!.mode === "search"; i++) {
      runTicks(sim, 1, still(foe));
      nearest = Math.min(nearest, Math.hypot(b.x - lead.x, b.y - lead.y));
      searched++;
    }
    expect(nearest).toBeLessThan(1);
    expect(b.bot!.mode).toBe("patrol");
    expect(seconds(searched)).toBeLessThanOrEqual(BOT.searchTime + TICK_DT);
  });
});

describe("B1: an enemy that was only heard is never fired at", () => {
  test("a machine gunner suppresses where it last SAW its foe; a sound elsewhere neither moves its fire nor renews it", () => {
    for (const d of HEAVY) {
      const sim = arena({ botViewHalfWidth: 30, botViewHalfHeight: 12 });
      const b = bot(sim, 3.5, 6.5, { primary: d.id });
      const foe = addAt(sim, 10.5, 6.5, { team: 0, name: "target", aim: Math.PI });
      const engaged = shotsBy(runTicks(sim, ticks(2), still(foe)), b.id);
      expect({ id: d.id, engaged: engaged.length > 0 }).toEqual({ id: d.id, engaged: true });
      // The foe is gone behind the block in the middle; a third of a second later something clatters 5 m to the south.
      foe.x = 22.5;
      const t0 = sim.state.tick;
      const after = runTicks(sim, ticks(0.3), still(foe));
      makeNoise(sim, { x: 8.5, y: 11.5, reach: 20, by: foe.id, source: "test-clack" });
      after.push(...runTicks(sim, ticks(4), still(foe)));
      const shots = shotsBy(after, b.id);
      const window = d.bot!.suppress!;
      expect({ id: d.id, suppressing: shots.length > 3 }).toEqual({ id: d.id, suppressing: true });
      // Every round goes east, where the foe was seen — none toward the sound (south-east, 0.79 rad) —
      for (const e of shots) expect({ id: d.id, at: e.at, toSeen: Math.abs(e.angle) < 0.25 }).toEqual({ id: d.id, at: e.at, toSeen: true });
      // — and no longer than the hint says after it last saw him: the sound gave it no new window.
      expect({ id: d.id, stops: seconds(shots.at(-1)!.at - t0) <= window + 0.1 }).toEqual({ id: d.id, stops: true });
      // It heard it, all the same: that is where it goes to look next.
      expect(leadAt(b)).toMatchObject({ kind: "noise" });
    }
  });

  test("heard behind a wall and never seen: not one round, whatever it carries", () => {
    const guns = [...HEAVY.map((d) => d.id), "carbine", "scattergun", "longshot"];
    for (const gun of guns) {
      const sim = new Sim(ROOMS, { seed: 4, rules: { godMode: true } });
      const b = bot(sim, 14.5, 2.5, { primary: gun });
      const foe = addAt(sim, 6.5, 2.5, { team: 0, aim: Math.PI });
      const log = runTicks(sim, ticks(6), (i) => new Map([[foe.id, cmd({ aimAngle: Math.PI, moveY: i % 128 < 64 ? 1 : -1, buttons: i % 24 === 0 ? BUTTON.Fire : 0 })]]));
      expect(shotsBy(log, foe.id).length).toBeGreaterThan(8);
      expect({ gun, heard: b.bot!.memory.heard !== null, seen: b.bot!.memory.seen.length }).toEqual({ gun, heard: true, seen: 0 });
      expect({ gun, shots: shotsBy(log, b.id).length }).toEqual({ gun, shots: 0 });
    }
  });

  test("flashed on its way to a sound, it does not spray at the sound: a blind spray is for a foe it was fighting", () => {
    let sprayedAtFoe = 0;
    for (let seed = 1; seed <= 12; seed++) {
      // Going after a sound, never having seen anyone:
      const sim = arena({}, seed);
      const b = bot(sim, 5.5, 6.5);
      const foe = addAt(sim, 22.5, 6.5, { team: 0, aim: Math.PI });
      runTicks(sim, 1, still(foe));
      makeNoise(sim, { x: 9.5, y: 10.5, reach: 12, by: foe.id, source: "test-clack" });
      runTicks(sim, ticks(0.3), still(foe));
      expect(b.bot!.mode).toBe("search");
      setBlind(b, 1, 1.5);
      const log = runTicks(sim, ticks(1.5), still(foe));
      expect({ seed, shots: shotsBy(log, b.id).length }).toEqual({ seed, shots: 0 });
      // Fighting one it sees, it may still spray where it saw him (the flashbang's own tests hold the rest).
      const fight = arena({}, seed);
      const c = bot(fight, 5.5, 2.5);
      const seen = addAt(fight, 12.5, 2.5, { team: 0, aim: Math.PI });
      runTicks(fight, ticks(1), still(seen));
      setBlind(c, 1, 1.5);
      if (shotsBy(runTicks(fight, ticks(1.5), still(seen)), c.id).length > 0) sprayedAtFoe++;
    }
    expect(sprayedAtFoe).toBeGreaterThan(0);
  });

  test("a grenade goes only where it lost an enemy it saw: going after a sound, a Hard bot throws none — and still goes to look", () => {
    for (const level of ["hard", "expert"]) {
      const sim = new Sim(FIELD, { seed: 5, rules: { godMode: true, botDifficulty: level } });
      const b = bot(sim, 20.5, 20.5);
      const foe = addAt(sim, 50.5, 30.5, { team: 0, aim: Math.PI });
      expect(b.items.some((it) => it.def === "he" && it.count > 0)).toBe(true);
      runTicks(sim, 1, still(foe));
      makeNoise(sim, { x: 31.5, y: 20.5, reach: 15, by: foe.id, source: "test-clack" });
      const x0 = b.x;
      const log = runTicks(sim, ticks(4), still(foe));
      expect({ level, throws: of(log, "throw").filter((e) => e.soldierId === b.id).length }).toEqual({ level, throws: 0 });
      expect(b.x).toBeGreaterThan(x0 + 4);
    }
  });
});

/** The guns a test of "whatever it carries" names exist (a renamed item would make the loop above test nothing). */
test("the guns named above are items", () => {
  for (const id of ["carbine", "scattergun", "longshot"]) expect(ITEMS.find(id)?.id).toBe(id);
});
