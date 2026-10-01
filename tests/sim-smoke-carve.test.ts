/**
 * CS2-style smoke carving (user feedback: "bullets that go through smoke
 * destroy that line for a short duration"). Every bullet whose ray crosses a
 * cloud carves a tunnel along it (a capsule, open at first, filling back in
 * over CARVE.bullet.refill); an HE blast carves a big hole that fills in over
 * CARVE.blast.refill. The carves live in the cloud (state: bounded, hashed,
 * deterministic), so lineOfSight — bots, flashbangs, the fog of war — sees
 * through a fresh tunnel. Hitscan damage ignores smoke as before.
 */
import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { HE_BLAST as HE } from "../src/sim/content/projectiles";
import { smokeDrift } from "../src/sim/smoke-clouds";
import { limitCarves, smokeDisc } from "../src/client/sight-carve";
import { MAX_CARVES } from "../src/render/frame-uniforms";
import { visibleEnemy } from "../src/sim/bot-senses";
import { denseLength, lineOfSight, SMOKE_SEE_DEPTH, smokeClear, smokeSeeReach } from "../src/sim/los";
import { Sim } from "../src/sim/sim";
import { CARVE, carveBlast, carveBullet, carveOpenAt, carveRadius, smokeDensityAt } from "../src/sim/smoke-carve";
import { smokeExtent } from "../src/sim/smoke";
import type { SmokeCloud, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, of, rangeSim, runTicks, type Logged } from "./sim-fixtures";
import { FIELD } from "./sim-yards";
import { addCloud, addGrenade, clouds } from "./world-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** A dense cloud (age 5 s) on the range's firing line. */
function smokeOn(sim: Sim, x = 20.5, y = 4.5): SmokeCloud {
  return addCloud(sim, { x, y, age: 5, duration: 16.25, radius: 3.5 });
}

/** One carbine round fired from `s` along `aim`: its bullet event. */
function fireOnce(sim: Sim, s: Soldier, aim: number): Logged & { type: "bullet" } {
  const log = runTicks(sim, 2, (i) => new Map([[s.id, cmd({ aimAngle: aim, buttons: i === 0 ? 1 : 0 })]]));
  return of(log, "bullet")[0]! as Logged & { type: "bullet" };
}

/** Points `before` m before the bullet's start and `past` m along it, on its line. */
function along(b: { x0: number; y0: number; x1: number; y1: number }, from: number, to: number): [number, number, number, number] {
  const len = Math.hypot(b.x1 - b.x0, b.y1 - b.y0);
  const ux = (b.x1 - b.x0) / len;
  const uy = (b.y1 - b.y0) / len;
  return [b.x0 + ux * from, b.y0 + uy * from, b.x0 + ux * to, b.y0 + uy * to];
}

describe("a bullet through smoke", () => {
  test("carves a tunnel along its line: you can see down it, not across it or beside it", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5, { aim: 0 });
    arm(sim, s, "carbine");
    const c = smokeOn(sim);
    const [ax, ay, bx, by] = [10.5, 4.5, 30.5, 4.5];
    expect(lineOfSight(sim.map, clouds(sim), ax, ay, bx, by)).toBe(false);
    const b = fireOnce(sim, s, 0);
    expect(c.carves).toHaveLength(1);
    const carve = c.carves[0]!;
    expect(carve.radius).toBe(CARVE.bullet.radius);
    expect(carve.refill).toBe(CARVE.bullet.refill);
    // The tunnel runs only through the cloud: its ends are on the cloud's rim.
    expect(Math.hypot(carve.ax - c.x, carve.ay - c.y)).toBeCloseTo(c.radius, 6);
    expect(Math.hypot(carve.bx - c.x, carve.by - c.y)).toBeCloseTo(c.radius, 6);
    // Down the bullet's own line: clear, from behind the shooter to beyond the cloud.
    const line = along(b, -0.5, 18);
    expect(lineOfSight(sim.map, clouds(sim), ...line)).toBe(true);
    // Across it, or parallel a metre beside it: still blocked.
    expect(lineOfSight(sim.map, clouds(sim), 20.5, 1.2, 20.5, 7.8)).toBe(false);
    expect(lineOfSight(sim.map, clouds(sim), line[0], line[1] + 1, line[2], line[3] + 1)).toBe(false);
  });

  test("announces the carve (smokeCarve) with the tunnel's axis, radius and refill", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5, { aim: 0 });
    arm(sim, s, "carbine");
    const c = smokeOn(sim);
    const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: 1 })]]));
    const e = of(log, "smokeCarve");
    expect(e).toHaveLength(1);
    const carve = c.carves[0]!;
    expect(e[0]).toMatchObject({ smokeId: c.id, source: "bullet", radius: CARVE.bullet.radius, refill: CARVE.bullet.refill });
    // The event says where it was carved; the cloud, and the hole in it, has drifted one tick downwind since.
    const drift = smokeDrift(sim.rules, sim.state.time);
    const [dx, dy] = [drift.x * TICK_DT, drift.y * TICK_DT];
    expect([e[0]!.ax, e[0]!.ay, e[0]!.bx, e[0]!.by].map((v) => v.toFixed(9))).toEqual([carve.ax - dx, carve.ay - dy, carve.bx - dx, carve.by - dy].map((v) => v.toFixed(9)));
  });

  test("fills back in: still open part way through, blocked again once the refill time has passed, then forgotten", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5, { aim: 0 });
    arm(sim, s, "carbine");
    const c = smokeOn(sim);
    const b = fireOnce(sim, s, 0);
    const line = along(b, 0, 18);
    runTicks(sim, ticks(CARVE.bullet.refill * 0.4));
    expect(lineOfSight(sim.map, clouds(sim), ...line)).toBe(true);
    expect(carveRadius(c, c.carves[0]!)).toBeLessThan(CARVE.bullet.radius);
    expect(carveRadius(c, c.carves[0]!)).toBeGreaterThan(0);
    runTicks(sim, ticks(CARVE.bullet.refill * 0.6) + 2);
    expect(lineOfSight(sim.map, clouds(sim), ...line)).toBe(false);
    expect(c.carves).toHaveLength(0);
  });

  test("a bullet that misses the cloud, or a cloud not yet there, carves nothing", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 1.5, { aim: 0 });
    arm(sim, s, "carbine");
    const c = smokeOn(sim, 20.5, 6.5);
    c.radius = 2;
    fireOnce(sim, s, 0);
    expect(c.carves).toHaveLength(0);
    const young = smokeOn(sim, 30.5, 1.5);
    young.age = 0;
    carveBullet(sim, 25, 1.5, 35, 1.5);
    expect(young.carves).toHaveLength(0);
  });

  test("hitscan damage still ignores smoke: a dummy behind a cloud takes the round", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5, { aim: 0 });
    arm(sim, s, "carbine");
    smokeOn(sim);
    const target = addAt(sim, 28.5, 4.5, { team: 1 });
    const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: 1 })]]));
    expect(of(log, "hit").some((h) => h.targetId === target.id)).toBe(true);
  });

  test("a bot sees an enemy down the tunnel the enemy's shot carved, and loses it as the smoke fills back in", () => {
    const sim = new Sim(FIELD, { seed: 5, rules: { godMode: true } });
    const bot = addAt(sim, 20.5, 20.5, { team: 1, aim: 0, isBot: true, name: "bot" });
    const foe = addAt(sim, 30.5, 20.5, { team: 0, aim: Math.PI });
    arm(sim, foe, "sidearm");
    addCloud(sim, { x: 25.5, y: 20.5, age: 5, duration: 16.25, radius: 3.5 });
    // The bot stands facing the cloud (a puppet); what it would see is its senses' call.
    const sees: boolean[] = [];
    const shotAt = ticks(0.5);
    for (let i = 0; i < ticks(3); i++) {
      const commands = new Map([
        [bot.id, cmd({ aimAngle: 0 })],
        [foe.id, cmd({ aimAngle: Math.PI, buttons: i === shotAt ? 1 : 0 })],
      ]);
      runTicks(sim, 1, () => commands);
      sees.push(visibleEnemy(sim, bot)?.id === foe.id);
    }
    expect(sees.slice(0, shotAt).some(Boolean)).toBe(false);
    expect(sees.slice(shotAt, shotAt + ticks(0.5)).every(Boolean)).toBe(true);
    expect(sees[shotAt + ticks(CARVE.bullet.refill) + 2]).toBe(false);
  });
});

describe("an HE blast in smoke", () => {
  test("blows a big hole that clears the cloud, then fills back in over the blast refill time", () => {
    const sim = rangeSim();
    const c = smokeOn(sim);
    addGrenade(sim, "he", 20.5, 4.5, { fuse: TICK_DT / 2, resting: true });
    const across = [14.5, 4.5, 26.5, 4.5] as const;
    const down = [20.5, 1.2, 20.5, 7.8] as const;
    expect(lineOfSight(sim.map, clouds(sim), ...across)).toBe(false);
    const log = runTicks(sim, 1);
    expect(of(log, "explode")).toHaveLength(1);
    expect(of(log, "smokeCarve")).toEqual([expect.objectContaining({ smokeId: c.id, source: "blast", ax: 20.5, ay: 4.5, bx: 20.5, by: 4.5, radius: CARVE.blast.radius, refill: CARVE.blast.refill })]);
    expect(CARVE.blast.radius).toBeCloseTo(HE.radius, 6);
    expect(lineOfSight(sim.map, clouds(sim), ...across)).toBe(true);
    expect(lineOfSight(sim.map, clouds(sim), ...down)).toBe(true);
    runTicks(sim, ticks(1));
    expect(lineOfSight(sim.map, clouds(sim), ...across)).toBe(true);
    runTicks(sim, ticks(CARVE.blast.refill - 1) + 2);
    expect(lineOfSight(sim.map, clouds(sim), ...across)).toBe(false);
    expect(c.carves).toHaveLength(0);
  });

  test("a blast out of reach of a cloud leaves it alone", () => {
    const sim = rangeSim();
    const c = smokeOn(sim, 40.5, 4.5);
    carveBlast(sim, 20.5, 4.5, CARVE.blast.radius);
    expect(c.carves).toHaveLength(0);
  });
});

describe("carves in the state", () => {
  test("are bounded per cloud: the most filled-in carve gives way to a new one", () => {
    const sim = rangeSim();
    const c = smokeOn(sim);
    for (let i = 0; i < CARVE.max + 10; i++) {
      carveBullet(sim, 10.5, 2 + i * 0.1, 30.5, 2 + i * 0.1);
      c.age += 0.01;
    }
    expect(c.carves).toHaveLength(CARVE.max);
    // The newest ones stayed (the oldest went first).
    expect(Math.min(...c.carves.map((k) => k.at))).toBeCloseTo(5 + 10 * 0.01, 9);
    // A blast (slow to fill) outlives a bullet carve made just before it.
    carveBlast(sim, 20.5, 4.5, CARVE.blast.radius);
    c.age += 0.5;
    for (let i = 0; i < CARVE.max - 1; i++) carveBullet(sim, 10.5, 3.5, 30.5, 3.5);
    expect(c.carves.some((k) => k.radius === CARVE.blast.radius)).toBe(true);
  });

  test("are bounded over all clouds at what a frame carries (C12): the most filled-in hole anywhere gives way", () => {
    expect(CARVE.total).toBe(MAX_CARVES);
    const sim = rangeSim();
    const a = smokeOn(sim, 12.5, 4.5);
    const b = smokeOn(sim, 24.5, 4.5);
    const c = smokeOn(sim, 36.5, 4.5);
    const all = (): number => a.carves.length + b.carves.length + c.carves.length;
    // A hole in the first cloud, older than all that follow.
    carveBullet(sim, 9.5, 4.5, 15.5, 4.5);
    for (const cloud of [a, b, c]) cloud.age += 0.2;
    // Then rounds through the other two until the three hold a frame's worth between them.
    for (let i = 0; all() < CARVE.total; i++) {
      const y = 2 + (i % 16) * 0.3;
      carveBullet(sim, i % 2 === 0 ? 21.5 : 33.5, y, i % 2 === 0 ? 27.5 : 39.5, y);
      for (const cloud of [a, b, c]) cloud.age += 0.005;
    }
    expect([a.carves.length, all()]).toEqual([1, CARVE.total]);
    // One more, through a cloud with room of its own: never more than the frame carries, and the oldest went.
    carveBullet(sim, 33.5, 6.9, 39.5, 6.9);
    expect([a.carves.length, all()]).toEqual([0, CARVE.total]);
    for (let i = 0; i < 40; i++) carveBullet(sim, 9.5, 2 + i * 0.1, 15.5, 2 + i * 0.1);
    expect(all()).toBe(CARVE.total);
    // What sight walks is what the frame gets: nothing for the frame's own limit to drop.
    const discs = clouds(sim).map((cloud) => smokeDisc(cloud)!);
    limitCarves(discs);
    expect(discs.reduce((n, d) => n + (d.carves?.length ?? 0), 0)).toBe(all());
  });

  test("are covered by the state hash, and two runs carve alike", () => {
    const run = () => {
      const sim = rangeSim();
      const s = addAt(sim, 10.5, 4.5, { aim: 0 });
      arm(sim, s, "carbine");
      smokeOn(sim);
      const hashes: number[] = [];
      for (let i = 0; i < ticks(2); i++) {
        runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: Math.sin(i / 9) * 0.1, buttons: i < 40 ? 1 : 0 })]]));
        hashes.push(sim.stateHash());
      }
      return { sim, hashes };
    };
    const a = run();
    const b = run();
    expect(a.hashes).toEqual(b.hashes);
    expect(clouds(a.sim)[0]!.carves.length).toBeGreaterThan(1);
    const before = a.sim.stateHash();
    clouds(a.sim)[0]!.carves[0]!.ax += 1e-9;
    expect(a.sim.stateHash()).not.toBe(before);
  });
});

describe("carve queries for the client", () => {
  const cloudWith = (): SmokeCloud => {
    const sim = rangeSim();
    const c = smokeOn(sim);
    carveBullet(sim, 10.5, 4.5, 30.5, 4.5);
    return c;
  };

  test("density: none on a fresh tunnel's axis, the cloud's own density away from it, nothing outside the cloud", () => {
    const c = cloudWith();
    const dense = smokeExtent(c).density;
    expect(smokeDensityAt(c, 20.5, 4.5)).toBe(0);
    expect(carveOpenAt(c, 20.5, 4.5)).toBe(1);
    expect(smokeDensityAt(c, 20.5, 6)).toBe(dense);
    expect(carveOpenAt(c, 20.5, 6)).toBe(0);
    expect(smokeDensityAt(c, 20.5, 4.5 + CARVE.bullet.radius)).toBeCloseTo(dense * 0.5, 6);
    expect(smokeDensityAt(c, 30, 4.5)).toBe(0);
  });

  test("denseLength and smokeSeeReach agree with the sight rule, carves or not", () => {
    const rng = new Rng(11);
    for (const carved of [false, true]) {
      const c = carved ? cloudWith() : { ...cloudWith(), carves: [] };
      for (let i = 0; i < 2000; i++) {
        const ax = rng.range(14, 27);
        const ay = rng.range(0, 9);
        const bx = rng.range(14, 27);
        const by = rng.range(0, 9);
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 1e-3) continue;
        const clear = smokeClear([c], ax, ay, bx, by);
        expect(clear).toBe(denseLength(c, ax, ay, bx, by) <= SMOKE_SEE_DEPTH);
        const reach = smokeSeeReach(c, ax, ay, (bx - ax) / len, (by - ay) / len, 100);
        // Away from the exact boundary, the reach along the ray says the same.
        if (Math.abs(reach - len) > 1e-6) expect(len <= reach).toBe(clear);
      }
    }
  });
});
