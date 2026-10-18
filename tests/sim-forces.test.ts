/**
 * Forces (sim/forces/forces.ts) through the Void Pearl (content/arcana/space.ts): a projectile's field — a pull — on
 * each kind of thing: soldiers carried on top of their own step, grenades lying and flying, a rocket, a weapon on the
 * floor; what a wall keeps out of it; its beginning, its end and the pop; that it is deterministic, leaves bots whole
 * and does not stall a tick.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { CHANGELING_BOLT_PROJECTILE, RIFT_DAGGER_PROJECTILE, VOID_HOLDS, VOID_OPENS, VOID_PEARL, VOID_PEARL_PROJECTILE, VOID_POP, VOID_PULL } from "../src/sim/content/arcana/space";
import { RPG_ROCKET } from "../src/sim/content/arsenal/launchers";
import { fieldOf, forceAt, openFields, type Draw, type Field } from "../src/sim/forces/forces";
import { parseMap } from "../src/sim/map-parser";
import { PROJECTILE, spawnProjectile, type ProjectileEntity } from "../src/sim/projectiles/projectile";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { roomAt } from "../src/sim/world/blockers";
import { emplacement, emplacementSim, NEST, pressUse } from "./emplacement-fixtures";
import { addAt, cmd, hold, of, raise, runTicks } from "./sim-fixtures";
import { flying, lay, ticks, toss, WARP_YARD } from "./warp-fixtures";
import { addPickup } from "./world-fixtures";

const PEARL = VOID_PEARL_PROJECTILE.id;
/** Something inert that lies where it is put and rolls like a grenade: a rift dagger (no fuse; gone after 4 s). */
const STONE = RIFT_DAGGER_PROJECTILE.id;

const yard = (rules = {}): Sim => new Sim(WARP_YARD, { seed: 11, rules: { infiniteAmmo: false, botsAi: false, ...rules } });

/** A pearl lying at (x, y), its field open from now, for `holds` s. */
function openPearl(sim: Sim, owner: Soldier, x: number, y: number, holds = VOID_HOLDS): ProjectileEntity {
  const p = spawnProjectile(sim, { def: PEARL, item: VOID_PEARL.id, owner: owner.id, team: owner.team, x, y, z: 0, vx: 0, vy: 0, vz: 0, fuse: holds });
  p.resting = true;
  p.age = VOID_OPENS;
  p.armed = true;
  return p;
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

describe("a pull, as a force kind", () => {
  test("whole at its point and nothing at its radius, eased inside its core; not through a wall", () => {
    const sim = yard();
    const f: Field = { id: 1, owner: -1, x: 6.5, y: 2.5, z: 0.2, angle: 0, def: VOID_PULL };
    const out: Draw = { dx: 0, dy: 0, dz: 0, share: 0, dist: 0 };
    // 3 m east of it, along the floor: half the way out, half the pull, drawn west.
    expect(forceAt(sim.map, f, 9.5, 2.5, 0.2, 1, out)).toBe(true);
    expect(out).toMatchObject({ dx: -1, dy: 0, dz: 0, dist: 3 });
    expect(out.share).toBeCloseTo(0.5, 9);
    // Nearer, more — until the core, where it eases to nothing.
    forceAt(sim.map, f, 7.5, 2.5, 0.2, 1, out);
    expect(out.share).toBeCloseTo(1 - 1 / VOID_PULL.radius, 9);
    forceAt(sim.map, f, 6.5 + VOID_PULL.core / 2, 2.5, 0.2, 1, out);
    expect(out.share).toBeCloseTo((1 - VOID_PULL.core / 2 / VOID_PULL.radius) * 0.5, 9);
    expect(forceAt(sim.map, f, 6.5 + VOID_PULL.radius, 2.5, 0.2, 1, out)).toBe(false);
    expect(forceAt(sim.map, f, 6.5, 2.5, 0.2, 1, out)).toBe(false);
    // Something in the air is drawn down toward the point too.
    forceAt(sim.map, f, 8.5, 2.5, 1.7, 1.85, out);
    expect(out.dz).toBeLessThan(-0.5);
    // Behind the wall block (x 13–14, y 4–5), from a point west of it: not reached.
    const west: Field = { ...f, x: 12.4, y: 5 };
    expect(forceAt(sim.map, west, 15.6, 5, 0.2, 1, out)).toBe(false);
    expect(forceAt(sim.map, west, 10.4, 5, 0.2, 1, out)).toBe(true);
  });
});

describe("the Void Pearl", () => {
  test("thrown, it opens 1.2 s later, holds 3 s and pops: a small blast", () => {
    const sim = yard();
    const s = addAt(sim, 3.5, 2.5);
    sim.give(s.id, VOID_PEARL.id);
    raise(s, VOID_PEARL.id);
    const log = [...toss(sim, s, 0, 6), ...runTicks(sim, ticks(VOID_OPENS + VOID_HOLDS + 0.3))];
    const [thrown] = of(log, "throw");
    const [open] = of(log, "field");
    const [end] = of(log, "fieldEnd");
    const [pop] = of(log, "explode");
    expect(open).toMatchObject({ ownerId: s.id, item: VOID_PEARL.id, def: PEARL, kind: "pull", radius: VOID_PULL.radius });
    expect((open!.at - thrown!.at) * TICK_DT).toBeCloseTo(VOID_OPENS, 1);
    expect(open!.time).toBeCloseTo(VOID_HOLDS, 1);
    expect((end!.at - open!.at) * TICK_DT).toBeCloseTo(VOID_HOLDS, 1);
    expect(pop).toMatchObject({ ownerId: s.id, item: VOID_PEARL.id, radius: VOID_POP.radius, x: end!.x, y: end!.y });
    expect(pop!.at).toBe(end!.at);
    expect(flying(sim, PEARL)).toEqual([]);
    // It came down about where it was aimed, and before it opened it held nothing.
    expect(Math.abs(end!.x - 9.5)).toBeLessThan(1.5);
    expect(of(log, "field")).toHaveLength(1);
  });

  test("before it opens it draws nothing; open, it is the one force in the world", () => {
    const sim = yard();
    const s = addAt(sim, 3.5, 2.5);
    const p = spawnProjectile(sim, { def: PEARL, item: VOID_PEARL.id, owner: s.id, team: s.team, x: 6.5, y: 2.5, z: 0, vx: 0, vy: 0, vz: 0 });
    p.resting = true;
    expect(fieldOf(p)).toBeNull();
    runTicks(sim, ticks(VOID_OPENS) - 2);
    expect([s.x, s.y]).toEqual([3.5, 2.5]);
    expect(openFields(sim, [])).toEqual([]);
    runTicks(sim, 3);
    expect(fieldOf(p)).toBe(VOID_PULL);
    expect(openFields(sim, [])).toEqual([{ id: p.id, owner: s.id, x: 6.5, y: 2.5, z: VOID_PULL.rise, angle: p.angle, def: VOID_PULL }]);
  });

  test("a soldier standing is carried to it, slower the farther off, never past it; its own velocity stays its legs'", () => {
    const sim = yard();
    const near = addAt(sim, 8.5, 2.5);
    const far = addAt(sim, 11.5, 2.5, { team: 1 });
    const pearl = openPearl(sim, near, 6.5, 2.5);
    runTicks(sim, 1);
    // One tick: its drift's share of 4.2 m/s.
    expect(8.5 - near.x).toBeCloseTo(VOID_PULL.drift * (1 - 2 / VOID_PULL.radius) * TICK_DT, 6);
    expect(11.5 - far.x).toBeCloseTo(VOID_PULL.drift * (1 - 5 / VOID_PULL.radius) * TICK_DT, 6);
    expect([near.vx, near.vy, near.y]).toEqual([0, 0, 2.5]);
    runTicks(sim, ticks(2.5));
    // The near one is at it (the two never share a spot: bodies are solid), on its own side.
    expect(dist(near, pearl)).toBeLessThan(0.75);
    expect(near.x).toBeGreaterThanOrEqual(pearl.x - 0.05);
    expect(far.x).toBeLessThan(11.5);
    expect(far.x).toBeGreaterThan(near.x);
    expect([near.vx, near.vy]).toEqual([0, 0]);
  });

  test("a runner gets away from it — out of its pop's reach before it pops —, a walker is drawn in; one sitting at a gun is not moved", () => {
    const sim = yard();
    const runner = addAt(sim, 7.5, 2.5);
    const walker = addAt(sim, 7.5, 6.5, { team: 1 });
    const a = openPearl(sim, runner, 6.5, 2.5);
    const b = openPearl(sim, walker, 6.5, 6.5);
    runTicks(sim, ticks(VOID_HOLDS) - 2, () =>
      new Map([
        [runner.id, cmd({ moveX: 1, moveY: 0 })],
        [walker.id, cmd({ moveX: 1, moveY: 0, buttons: BUTTON.Walk })],
      ]),
    );
    expect(dist(runner, a)).toBeGreaterThan(VOID_POP.radius + runner.radius);
    expect(dist(walker, b)).toBeLessThan(1);
    // Seated: the gun holds its gunner.
    const nest = emplacementSim({ rules: { botsAi: false } });
    const gunner = addAt(nest, NEST.x - 0.9, NEST.y, { team: 0 });
    pressUse(nest, gunner);
    expect(gunner.seat).toBe(emplacement(nest).id);
    const at = { x: gunner.x, y: gunner.y };
    openPearl(nest, gunner, NEST.x - 3, NEST.y);
    runTicks(nest, ticks(1));
    expect({ x: gunner.x, y: gunner.y }).toEqual(at);
  });

  test("a wall between keeps a soldier and a grenade out of it", () => {
    const sim = yard();
    const s = addAt(sim, 15.6, 5);
    const stone = lay(sim, STONE, s, 15.5, 4.2);
    stone.resting = true;
    openPearl(sim, s, 12.4, 5);
    runTicks(sim, ticks(1));
    expect([s.x, s.y]).toEqual([15.6, 5]);
    expect([stone.x, stone.y, stone.resting]).toEqual([15.5, 4.2, true]);
  });

  test("a grenade lying within its grip rolls in and is consumed; one too far off stays where it is", () => {
    const sim = yard();
    const s = addAt(sim, 3.5, 8.5);
    const taken = lay(sim, STONE, s, 9.5, 2.5);
    const left = lay(sim, STONE, s, 12, 2.5);
    taken.resting = left.resting = true;
    const pearl = openPearl(sim, s, 6.5, 2.5);
    const log = runTicks(sim, ticks(2.6));
    expect(dist(taken, pearl)).toBeLessThan(VOID_PULL.core);
    expect(taken.dead).toBe(true);
    // 5.5 m off, the pull is under the floor's grip: it never stirs.
    expect([left.x, left.y, left.resting, left.vx]).toEqual([12, 2.5, true, 0]);
    // Taken up once, come to rest once: no rattling in the core.
    expect(of(log, "rest").filter((e) => e.grenadeId === taken.id).length).toBeLessThanOrEqual(2);
    // The pearl itself feels nothing of its own.
    expect([pearl.x, pearl.y, pearl.resting]).toEqual([6.5, 2.5, true]);
  });

  test("a grenade flying past bends toward it; so does a rocket, which a blast would not shove", () => {
    const bend = (withPearl: boolean, def: string, v: number, z: number): number => {
      const sim = yard();
      const s = addAt(sim, 3.5, 8.5);
      if (withPearl) openPearl(sim, s, 9.5, 4.3);
      // Along y = 2.5, eastward: the pearl lies 1.8 m to its south.
      const p = spawnProjectile(sim, { def, item: def, owner: s.id, team: s.team, x: 4.5, y: 2.5, z, vx: v, vy: 0, vz: def === STONE ? 2.5 : 0, angle: 0 });
      let south = 0;
      for (let i = 0; i < ticks(0.6) && !p.dead; i++) {
        runTicks(sim, 1);
        south = Math.max(south, p.y - 2.5);
      }
      return south;
    };
    expect(bend(false, STONE, 9, 1.2)).toBeLessThan(0.01);
    expect(bend(true, STONE, 9, 1.2)).toBeGreaterThan(0.4);
    expect(bend(false, RPG_ROCKET.id, 35, 1.3)).toBeLessThan(0.01);
    expect(bend(true, RPG_ROCKET.id, 35, 1.3)).toBeGreaterThan(0.08);
  });

  test("what flies level is drawn down to it too: a bolt of light that would fly on at chest height dives", () => {
    const lowest = (withPearl: boolean): number => {
      const sim = yard();
      const s = addAt(sim, 3.5, 8.5);
      if (withPearl) openPearl(sim, s, 9.5, 3.4);
      const p = spawnProjectile(sim, { def: CHANGELING_BOLT_PROJECTILE.id, item: CHANGELING_BOLT_PROJECTILE.id, owner: s.id, team: s.team, x: 4.5, y: 2.5, z: 1.2, vx: 18, vy: 0, vz: 0, angle: 0 });
      let low = p.z;
      for (let i = 0; i < ticks(0.5) && !p.dead; i++) {
        runTicks(sim, 1);
        low = Math.min(low, p.z);
      }
      return low;
    };
    expect(lowest(false)).toBe(1.2);
    expect(lowest(true)).toBeLessThan(1.0);
  });

  test("a weapon on the floor slides to it; two pearls draw each other", () => {
    const sim = yard();
    const s = addAt(sim, 3.5, 8.5);
    const gun = addPickup(sim, "carbine", 9.5, 2.5);
    const pearl = openPearl(sim, s, 6.5, 2.5);
    runTicks(sim, ticks(2.4));
    expect(dist(gun, pearl)).toBeLessThan(VOID_PULL.core + 0.2);
    expect(gun.z).toBe(0);
    // One racked is not loose: a rack's stays (none here); two pearls 3 m apart close on each other.
    const duo = yard();
    const t = addAt(duo, 3.5, 8.5);
    const a = openPearl(duo, t, 16.5, 8);
    const b = openPearl(duo, t, 19.5, 8);
    runTicks(duo, ticks(1.5));
    expect(a.x).toBeGreaterThan(16.6);
    expect(b.x).toBeLessThan(19.4);
  });

  test("the pop: consumed things stay gone, whoever stands by it is hurt a little, and the field closes", () => {
    const sim = yard({ friendlyFire: true });
    const s = addAt(sim, 3.5, 8.5);
    const victim = addAt(sim, 8.4, 2.5, { team: 1 });
    const stone = lay(sim, STONE, s, 9, 3.4);
    const gun = addPickup(sim, "carbine", 8.5, 1.4);
    stone.resting = true;
    const pearl = openPearl(sim, s, 6.5, 2.5, 1.5);
    const log = runTicks(sim, ticks(1.5) + 2);
    const [pop] = of(log, "explode");
    expect(pop).toMatchObject({ grenadeId: pearl.id, radius: VOID_POP.radius });
    expect(of(log, "fieldEnd")).toHaveLength(1);
    // What reached the core is gone: the pop cannot throw it back out.
    expect(
      of(log, "push")
        .map((e) => e.targetKind)
        .sort(),
    ).toEqual([]);
    expect(stone.dead).toBe(true);
    expect(gun.dead).toBe(true);
    expect(victim.hp).toBeLessThan(100);
    expect(victim.hp).toBeGreaterThanOrEqual(100 - VOID_POP.damage);
    expect(openFields(sim, [])).toEqual([]);
    const at = { x: victim.x, y: victim.y };
    runTicks(sim, ticks(0.5));
    expect({ x: victim.x, y: victim.y }).toEqual(at);
    expect(gun.dead).toBe(true);
  });

  test("deterministic: the same throw and the same crowd, the same state", () => {
    const run = (): number => {
      const sim = yard({ botsAi: true });
      const s = addAt(sim, 3.5, 2.5);
      for (let i = 0; i < 4; i++) addAt(sim, 8 + i, 2 + (i % 2), { team: 1, isBot: true });
      addPickup(sim, "carbine", 10, 3.5);
      lay(sim, STONE, s, 9, 1.5).resting = true;
      sim.give(s.id, VOID_PEARL.id);
      raise(s, VOID_PEARL.id);
      toss(sim, s, 0, 6);
      runTicks(sim, ticks(VOID_OPENS + VOID_HOLDS + 0.5), (i) => new Map([[s.id, cmd({ moveX: Math.sin(i / 9), moveY: Math.cos(i / 7), aimAngle: i / 40 })]]));
      return sim.stateHash();
    };
    expect(run()).toBe(run());
  });

  test("bots drawn in stay whole: finite, with room where they stand, and they play on once it pops", () => {
    const sim = yard({ botsAi: true, botsFire: false });
    const s = addAt(sim, 3.5, 8.5);
    const bots = [addAt(sim, 8, 2.5, { team: 1, isBot: true }), addAt(sim, 9.5, 3.5, { team: 1, isBot: true }), addAt(sim, 7.2, 4.4, { isBot: true })];
    openPearl(sim, s, 6.5, 2.5);
    runTicks(sim, ticks(VOID_HOLDS + 2));
    for (const b of bots) {
      expect(Number.isFinite(b.x + b.y + b.vx + b.vy + b.aim + b.hp)).toBe(true);
      expect(roomAt(sim, b.x, b.y, b.radius - 1e-6)).toBe(true);
    }
    const before = bots.map((b) => [b.x, b.y]);
    runTicks(sim, ticks(3));
    expect(bots.some((b, i) => b.alive && (b.x !== before[i]![0] || b.y !== before[i]![1]))).toBe(true);
  });

  test("it does not stall a tick: a crowd and a floor full of loose things inside one, well under a frame", () => {
    const open = parseMap({ id: "test-void-open", name: "Open", map: ["H".repeat(32), `HA${".".repeat(28)}BH`, ...Array.from({ length: 19 }, () => `H${".".repeat(30)}H`), "H".repeat(32)] });
    const sim = new Sim(open, { seed: 3, rules: { botsAi: false, infiniteAmmo: false } });
    const s = addAt(sim, 3.5, 3.5);
    for (let i = 0; i < 31; i++) addAt(sim, 11 + (i % 8) * 1.2, 6 + Math.floor(i / 8) * 1.4, { team: i % 2 });
    for (let i = 0; i < 24; i++) lay(sim, STONE, s, 12 + (i % 6) * 1.3, 7 + Math.floor(i / 6) * 1.1).resting = true;
    for (let i = 0; i < 16; i++) addPickup(sim, "carbine", 12.5 + (i % 4) * 1.6, 6.5 + Math.floor(i / 4) * 1.5);
    openPearl(sim, s, 15.5, 9);
    openPearl(sim, s, 17.5, 10.5);
    runTicks(sim, 8);
    const took: number[] = [];
    for (let i = 0; i < 120; i++) {
      const t = performance.now();
      sim.step(new Map());
      took.push(performance.now() - t);
    }
    took.sort((a, b) => a - b);
    // A frame is 16.7 ms; a tick of this — two pearls, 32 soldiers, 40 loose things — is a small part of one
    // (about 1.9 ms here, 0.3 ms of it the pull; the median, so a collector's pause in the run does not count).
    expect(took[60]!).toBeLessThan(6);
    expect(sim.world.all(PROJECTILE).length).toBeGreaterThan(0);
  });
});
