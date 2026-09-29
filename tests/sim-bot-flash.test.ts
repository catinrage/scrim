/**
 * Flashbangs really blind bots (user feedback: "flash bangs do not have any
 * effect on bots"). Blindness scales with the amount: a partly blinded bot
 * sees a smaller view, aims far worse and turns slower; a fully blinded one
 * drops the fight and panics (turns away, backs off, may spray wildly at
 * where it last saw an enemy); on recovery it must re-acquire with a fresh
 * reaction plus a short daze. Teammates are blinded the same way; a flash
 * behind a wall or in smoke does nothing.
 */
import { describe, expect, test } from "bun:test";
import { angleDiff } from "../src/core/math";
import { BLIND, blindAimError, sightScale, turnScale } from "../src/sim/bot-blind";
import { SENSES, visibleEnemy } from "../src/sim/bot-senses";
import { NORMAL } from "../src/sim/content/difficulties";
import { Sim } from "../src/sim/sim";
import type { ProjectileEntity } from "../src/sim/projectiles/projectile";
import type { Soldier } from "../src/sim/state";
import { TICK_DT, type Team } from "../src/sim/types";
import { parseMap } from "../src/sim/map-parser";
import type { MapData } from "../src/sim/map-types";
import { addAt, of, runTicks, type Logged } from "./sim-fixtures";
import { addGrenade } from "./world-fixtures";
import { FIELD } from "./sim-yards";
import { blindness } from "../src/sim/damage/status";
import { setBlind } from "./damage-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

const fieldSim = (seed = 3): Sim => new Sim(FIELD, { seed, rules: { godMode: true } });

const bot = (sim: Sim, x: number, y: number, aim = 0, team: Team = 1): Soldier => addAt(sim, x, y, { team, aim, isBot: true, name: "bot" });

/** A flashbang that pops next tick at (x, y), thrown by `owner`. */
function flashAt(sim: Sim, x: number, y: number, owner: Soldier): ProjectileEntity {
  return addGrenade(sim, "flash", x, y, { owner: owner.id, team: owner.team, fuse: TICK_DT / 2, resting: true });
}

interface Sample {
  tick: number;
  mode: string;
  aimError: number;
  dist: number;
  facing: number;
}

/**
 * A bot 10 m west of an enemy it is fighting (settled for `settle` s), then
 * `flash` (or nothing) and `seconds` more, sampled every tick.
 */
function duel(seed: number, flash: ((sim: Sim, b: Soldier, e: Soldier) => void) | null, seconds: number, settle = 1.5, map: MapData = FIELD) {
  const sim = new Sim(map, { seed, rules: { godMode: true } });
  const b = bot(sim, 20.5, 20.5, 0);
  const e = addAt(sim, 30.5, 20.5, { team: 0, aim: Math.PI, name: "enemy" });
  runTicks(sim, ticks(settle));
  expect(b.bot!.mode).toBe("engage");
  if (flash) flash(sim, b, e);
  const log: Logged[] = [];
  const samples: Sample[] = [];
  let fx = NaN;
  let fy = NaN;
  for (let i = 0; i < ticks(seconds); i++) {
    const step = runTicks(sim, 1);
    log.push(...step);
    const pop = of(step, "flash")[0];
    if (pop) {
      fx = pop.x;
      fy = pop.y;
    }
    const exact = Math.atan2(e.y - b.y, e.x - b.x);
    samples.push({
      tick: sim.state.tick,
      mode: b.bot!.mode,
      aimError: Math.abs(angleDiff(b.aim, exact)),
      dist: Number.isNaN(fx) ? 0 : Math.hypot(b.x - fx, b.y - fy),
      facing: Number.isNaN(fx) ? 0 : Math.abs(angleDiff(b.aim, Math.atan2(fy - b.y, fx - b.x))),
    });
  }
  return { sim, b, e, log, samples };
}

const shotsBy = (log: readonly Logged[], id: number) => of(log, "shot").filter((s) => s.soldierId === id);

describe("how blind a bot is", () => {
  test("sight shrinks smoothly to nothing at the blind limit; aim error grows and turning slows with the amount", () => {
    expect(sightScale(0)).toBe(1);
    expect(sightScale(SENSES.blindLimit)).toBe(0);
    expect(sightScale(1)).toBe(0);
    expect(sightScale(0.25)).toBeLessThan(0.9);
    expect(sightScale(0.25)).toBeGreaterThan(0.5);
    expect(sightScale(0.4)).toBeLessThan(sightScale(0.25));
    expect(blindAimError(0)).toBe(0);
    expect(blindAimError(0.25)).toBeGreaterThan(0.1);
    expect(turnScale(0)).toBe(1);
    expect(turnScale(0.25)).toBeLessThan(1);
    expect(turnScale(1)).toBeGreaterThan(0);
  });

  test("partly blinded, its screen is smaller: an enemy 9 m east is lost at 0.4 blind, one 3 m off is still seen", () => {
    const sim = fieldSim();
    const b = bot(sim, 20.5, 20.5, 0);
    const e = addAt(sim, 29.5, 20.5, { team: 0 });
    expect(visibleEnemy(sim, b)?.id).toBe(e.id);
    setBlind(b, 0.1);
    expect(visibleEnemy(sim, b)?.id).toBe(e.id);
    setBlind(b, 0.4);
    expect(visibleEnemy(sim, b)).toBeNull();
    e.x = 23.5;
    expect(visibleEnemy(sim, b)?.id).toBe(e.id);
    setBlind(b, SENSES.blindLimit);
    expect(visibleEnemy(sim, b)).toBeNull();
  });
});

describe("a flashbang in a bot's face", () => {
  const facing = (sim: Sim, b: Soldier, e: Soldier): void => void flashAt(sim, b.x + 5, b.y, e);

  test("it stops aimed fire for the whole hold (over 2 s), panics, then recovers and fights again", () => {
    let sprayed = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { b, e, log, samples } = duel(seed, facing, 7);
      const pop = of(log, "flash")[0]!.at;
      expect(of(log, "blind").find((x) => x.soldierId === b.id)!.amount).toBeGreaterThan(0.9);
      const blindUntil = pop + ticks(2);
      // Blind and panicking for over two seconds: never engaged, never aiming at the enemy.
      for (const s of samples.filter((x) => x.tick > pop && x.tick <= blindUntil)) expect(s.mode).toBe("blind");
      // Any shot in that time is a brief wild spray right after the flash.
      const blindShots = shotsBy(log, b.id).filter((s) => s.at > pop && s.at <= blindUntil);
      for (const s of blindShots) expect(s.at - pop).toBeLessThanOrEqual(ticks(BLIND.spray[1]) + 1);
      if (blindShots.length > 0) {
        sprayed++;
        const exact = Math.atan2(e.y - b.y, e.x - b.x);
        const wild = blindShots.reduce((m, s) => m + Math.abs(angleDiff(s.angle, exact)), 0) / blindShots.length;
        expect(wild).toBeGreaterThan(0.08);
      }
      // It turned away from the flash and backed off.
      const end = samples.find((x) => x.tick === blindUntil)!;
      const start = samples.find((x) => x.tick === pop)!;
      expect(end.facing).toBeGreaterThan(Math.PI / 2);
      expect(end.dist).toBeGreaterThan(start.dist + 0.5);
      // Recovered: fighting again, and hitting, before the end.
      expect(samples.some((x) => x.tick > blindUntil && x.mode === "engage")).toBe(true);
      expect(of(log, "hit").some((h) => h.attackerId === b.id && h.at > blindUntil)).toBe(true);
    }
    // Some bots spray in panic, some do not.
    expect(sprayed).toBeGreaterThan(0);
    expect(sprayed).toBeLessThan(6);
  });

  test("on recovery it re-acquires with a fresh reaction plus a daze, and a fresh aim error", () => {
    for (const seed of [1, 2, 3, 4]) {
      const { b, log, samples } = duel(seed, facing, 7);
      const pop = of(log, "flash")[0]!.at;
      const back = samples.find((x) => x.tick > pop && x.mode === "engage")!.tick;
      const firstAimed = shotsBy(log, b.id).find((s) => s.at > back);
      expect(firstAimed).toBeDefined();
      expect((firstAimed!.at - back) * TICK_DT).toBeGreaterThanOrEqual(NORMAL.react[0] + BLIND.daze[0] - TICK_DT);
    }
  });

  test("a teammate bot facing its own side's flash is blinded the same way", () => {
    const sim = fieldSim();
    const friend = bot(sim, 20.5, 20.5, 0, 0);
    const thrower = addAt(sim, 18.5, 22.5, { team: 0 });
    runTicks(sim, ticks(0.5));
    // Where it looks now (it patrols): 5 m ahead of it.
    flashAt(sim, friend.x + 5 * Math.cos(friend.aim), friend.y + 5 * Math.sin(friend.aim), thrower);
    const modes = new Set<string>();
    for (let i = 0; i < ticks(1.5); i++) {
      runTicks(sim, 1);
      modes.add(friend.bot!.mode);
    }
    expect(blindness(friend)).toBeGreaterThan(0.5);
    expect(modes.has("blind")).toBe(true);
  });

  test("determinism: the same flash twice gives the same states tick for tick", () => {
    const a = duel(4, facing, 5);
    const b = duel(4, facing, 5);
    expect(a.sim.stateHash()).toBe(b.sim.stateHash());
    expect(JSON.stringify(a.log)).toBe(JSON.stringify(b.log));
  });
});

describe("a flashbang off to the side", () => {
  test("partly blinds it: still fighting, but its aim is measurably worse and it lands fewer hits", () => {
    // 10 m square to its left, wherever its strafing took it: it sees the flash side-on (about a third: under the limit).
    const side = (sim: Sim, b: Soldier, e: Soldier): void => void flashAt(sim, b.x + 10 * Math.sin(b.aim), b.y - 10 * Math.cos(b.aim), e);
    let worse = 0;
    let blindHits = 0;
    let cleanHits = 0;
    for (const seed of [1, 2, 3, 4]) {
      // A partial flash is brief (its hold is FLASH.holdMax × a²): watch while it lasts.
      const flashed = duel(seed, side, 0.8);
      const clean = duel(seed, null, 0.8);
      const amount = of(flashed.log, "blind").find((x) => x.soldierId === flashed.b.id)!.amount;
      expect(amount).toBeGreaterThan(0.25);
      expect(amount).toBeLessThan(0.4);
      expect(flashed.samples.every((s) => s.mode === "engage")).toBe(true);
      const mean = (s: readonly Sample[]) => s.reduce((m, x) => m + x.aimError, 0) / s.length;
      const f = mean(flashed.samples);
      const c = mean(clean.samples);
      expect(f).toBeGreaterThan(0.05);
      if (f > c * 3) worse++;
      blindHits += of(flashed.log, "hit").filter((h) => h.attackerId === flashed.b.id).length;
      cleanHits += of(clean.log, "hit").filter((h) => h.attackerId === clean.b.id).length;
    }
    expect(worse).toBe(4);
    expect(blindHits).toBeLessThan(cleanHits * 0.6);
  });
});

describe("a flashbang it cannot see", () => {
  /**
   * The same duel with and without the flash (`setup` builds the same surroundings in both): no light reaches it —
   * it is not blinded and fights on as if nothing had happened (the bang only deafens it: sim/projectiles/flash.ts).
   */
  const unaffected = (map: MapData, setup: (sim: Sim, b: Soldier) => void, at: (b: Soldier) => { x: number; y: number }) => {
    const place = (sim: Sim, b: Soldier, e: Soldier): void => {
      setup(sim, b);
      const p = at(b);
      flashAt(sim, p.x, p.y, e);
    };
    const flashed = duel(2, place, 2, 1.5, map);
    const clean = duel(2, (sim, b) => setup(sim, b), 2, 1.5, map);
    expect(of(flashed.log, "flash")).toHaveLength(1);
    expect(of(flashed.log, "blind").filter((x) => x.soldierId === flashed.b.id)).toHaveLength(0);
    expect(blindness(flashed.b)).toBe(0);
    expect(of(flashed.log, "status").some((x) => x.targetId === flashed.b.id && x.status === "deafened")).toBe(true);
    expect(flashed.samples.map((s) => s.aimError)).toEqual(clean.samples.map((s) => s.aimError));
    expect(shotsBy(flashed.log, flashed.b.id).map((s) => s.at)).toEqual(shotsBy(clean.log, clean.b.id).map((s) => s.at));
    // In the open the same flash would have blinded it.
    const open = duel(2, (sim, b, e) => void flashAt(sim, at(b).x, at(b).y, e), 0.1);
    expect(of(open.log, "blind").find((x) => x.soldierId === open.b.id)!.amount).toBeGreaterThan(SENSES.blindLimit);
  };

  test("behind a wall: no light (the bang, muffled, deafens it)", () => {
    unaffected(WALLED, () => {}, () => ({ x: 23.5, y: 16.5 }));
  });

  test("inside a dense smoke cloud: no light (the bang deafens it)", () => {
    unaffected(
      FIELD,
      (sim, b) => void sim.state.smokes.push({ id: sim.state.nextId++, x: b.x + 3, y: b.y - 6, age: 5, duration: 16, radius: 3.5, carves: [] }),
      (b) => ({ x: b.x + 3, y: b.y - 6 }),
    );
  });
});

describe("a flashbang at its back", () => {
  /** The duel with a flash 3 m behind the bot (it faces its enemy, east): what the light leaves it, and whether it panics. */
  const behind = (map: MapData) => duel(3, (sim, b, e) => void flashAt(sim, b.x - 3, b.y, e), 1.5, 1.5, map);

  test("in the open: partly blinded (no panic), fighting on with a worse aim", () => {
    const { b, log, samples } = behind(FIELD);
    const amount = of(log, "blind").find((x) => x.soldierId === b.id)!.amount;
    expect(amount).toBeGreaterThan(0.3);
    expect(amount).toBeLessThan(SENSES.blindLimit);
    expect(samples.some((s) => s.mode === "blind")).toBe(false);
  });

  test("in a room: blinded past the limit — it panics, as a player whited out", () => {
    const { b, log, samples } = behind(ROOM);
    const amount = of(log, "blind").find((x) => x.soldierId === b.id)!.amount;
    expect(amount).toBeGreaterThan(SENSES.blindLimit);
    expect(samples.some((s) => s.mode === "blind")).toBe(true);
  });
});

/** The test field with a ring of tall walls round the tile (23, 16), 4 m north-east of the duelling bot. */
const WALLED = parseMap({
  id: "test-field-walled",
  name: "Walled field",
  map: FIELD.def.map.map((row, y) =>
    row
      .split("")
      .map((c, x) => (x >= 22 && x <= 24 && y >= 15 && y <= 17 && !(x === 23 && y === 16) ? "H" : c))
      .join(""),
  ),
});

/** The test field with a room round the duel: walls 3 m west of the bot, 2 m north and south, open to the east (its enemy). */
const ROOM = parseMap({
  id: "test-field-room",
  name: "Room in the field",
  map: FIELD.def.map.map((row, y) =>
    row
      .split("")
      .map((c, x) => ((x === 16 && y >= 18 && y <= 23) || ((y === 18 || y === 23) && x >= 16 && x <= 25) ? "H" : c))
      .join(""),
  ),
});
