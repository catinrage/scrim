/**
 * The Interceptor (sim/build/sentry-senses.ts "sky"; sim/projectiles/intercept.ts; content/buildings/sentry-sky.ts):
 * what an enemy throws, launches or flies within 8 m of it is shot out of the air — a grenade, a rocket, a shell, a
 * drone —, and what is out of its reach, behind a wall, on the floor or its own side's is left alone.
 */
import { describe, expect, test } from "bun:test";
import type { SentryState } from "../src/sim/build/sentry-brain";
import { SENTRY, type SentryWork, type SkySense } from "../src/sim/build/sentry-types";
import type { BuildingEntity } from "../src/sim/build/types";
import { BUTTON } from "../src/sim/command";
import { INTERCEPTOR, INTERCEPTOR_GUN } from "../src/sim/content/buildings/sentry-sky";
import type { HitscanAction } from "../src/sim/items/types";
import { PROJECTILE, spawnProjectile, type ProjectileEntity } from "../src/sim/projectiles/projectile";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { buildSim, putUp, ticks } from "./build-fixtures";
import { droneSim, fly, flyFor, launchKit, pilotAt } from "./drone-fixtures";
import { addAt, arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";

const WORK = INTERCEPTOR.works[0] as SentryWork;
const SKY = WORK.sense as SkySense;
const GUN = INTERCEPTOR_GUN.fire as HitscanAction;
const AT = { x: 14.5, y: 14.5 } as const;
const brain = (e: BuildingEntity): SentryState => e.work[0] as SentryState;
const gun = (e: BuildingEntity) => e.mounts[0]!;
const shotsOf = (log: readonly Logged[], e: BuildingEntity) => of(log, "shot").filter((s) => s.mountId === e.id);
const off = (p: { x: number; y: number }): number => Math.hypot(p.x - AT.x, p.y - AT.y);
const inFlight = (sim: Sim): readonly ProjectileEntity[] => sim.world.all(PROJECTILE);

/** An interceptor of team 0's at (14.5, 14.5), its owner out of the way; a friend beside it, and an enemy far east. */
function scene(rules: Parameters<typeof buildSim>[0] = {}) {
  const sim = buildSim(rules);
  const owner = addAt(sim, 4.5, 21.5, { team: 0 });
  putUp(sim, "generator", owner, AT.x - 4, AT.y);
  const it = putUp(sim, "interceptor", owner, AT.x, AT.y);
  const friend = addAt(sim, AT.x - 1.5, AT.y - 1.5, { team: 0 });
  const foe = addAt(sim, 40.5, 14.5, { team: 1, aim: Math.PI });
  return { sim, owner, it, friend, foe };
}

/** Something of `def`, `by`'s, flying from (x, y, z) at (vx, vy, vz). */
const fling = (sim: Sim, def: string, by: Soldier, x: number, y: number, z: number, vx: number, vy: number, vz: number, fuse?: number): ProjectileEntity =>
  spawnProjectile(sim, { def, item: def, owner: by.id, team: by.team, x, y, z, vx, vy, vz, ...(fuse !== undefined ? { fuse } : {}) });

describe("the Interceptor stands as a gun nobody crews", () => {
  test("its record: a gun on a mount, a belt of 300, at rest; it watches further than it fires", () => {
    const { it } = scene();
    expect(it.mounts).toHaveLength(1);
    expect(gun(it).item).toMatchObject({ def: "interceptor-gun", mag: 300, reserve: 0 });
    expect(brain(it)).toMatchObject({ mode: SENTRY.rest, target: -1, far: false });
    expect(SKY).toMatchObject({ kind: "sky", range: 8, ceiling: 12 });
    expect(SKY.watch).toBeGreaterThan(SKY.range * 2);
    expect(GUN.flak!.pad).toBeGreaterThan(0.2);
    // Its rounds reach what flies at the edge of its reach (a round's range is over the floor, at any height).
    expect(GUN.range).toBeGreaterThan(SKY.range + 1);
    expect(GUN.trigger.burst).toEqual({ count: 6, rpm: 1500 });
    expect(INTERCEPTOR.power?.needs).toBe(true);
  });
});

describe("what flies within its reach is shot out of the air", () => {
  test("a grenade thrown at it goes off in the air well short of it: whoever stands by it is unhurt", () => {
    const { sim, it, friend, foe } = scene();
    const g = fling(sim, "he", foe, 30.5, 14.5, 1.4, -14, 0, 4.5);
    const log = runTicks(sim, ticks(2));
    const [hit] = of(log, "intercepted");
    expect(hit).toMatchObject({ projectileId: g.id, how: "detonate", ownerId: foe.id, source: "interceptor-gun", mountId: it.id });
    expect(off(hit!)).toBeLessThanOrEqual(SKY.range + 0.5);
    expect(off(hit!)).toBeGreaterThan(SKY.range - 2);
    expect(hit!.z).toBeGreaterThan(1);
    const [burst] = of(log, "explode");
    expect([burst!.x, burst!.y, burst!.z]).toEqual([hit!.x, hit!.y, hit!.z]);
    expect(friend.hp).toBe(100);
    expect(it.hp).toBe(INTERCEPTOR.hp);
    // It made it out from afar, laid its gun on it, and fired only once it was in reach: one burst of six — its first
    // round struck, the rest went on through where the grenade was and were spent in the air beyond it.
    const alert = of(log, "building").find((b) => b.what === "alert")!;
    const shots = shotsOf(log, it);
    expect(shots[0]!.at).toBeGreaterThan(alert.at + ticks(WORK.react) - 2);
    expect(shots[0]!.at).toBe(hit!.at);
    expect(shots).toHaveLength(6);
    expect(of(log, "impact")).toHaveLength(0);
    const spent = of(log, "bullet").filter((b) => b.mountId === it.id && b.end === "floor");
    expect(spent).toHaveLength(5);
    for (const b of spent) expect(b.z1).toBeGreaterThan(1.5);
    expect(inFlight(sim)).toHaveLength(0);
    expect(gun(it).item.mag).toBe(294);
  });

  test("without it, the same grenade lands beside whoever stands there", () => {
    const sim = buildSim();
    const friend = addAt(sim, AT.x - 1.5, AT.y - 1.5, { team: 0 });
    const foe = addAt(sim, 40.5, 14.5, { team: 1, aim: Math.PI });
    fling(sim, "he", foe, 30.5, 14.5, 1.4, -14, 0, 4.5);
    const log = runTicks(sim, ticks(2));
    expect(of(log, "intercepted")).toHaveLength(0);
    expect(friend.hp).toBeLessThan(100);
  });

  test("a rocket fired at it bursts short of it", () => {
    const { sim, it, friend, foe } = scene();
    arm(sim, foe, "rpg7");
    const log = runTicks(sim, ticks(1.5), (i) => new Map([[foe.id, cmd({ aimAngle: Math.PI, aimDist: 26, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    const [rocket] = of(log, "launch");
    expect(rocket).toMatchObject({ def: "rpg-rocket" });
    const [hit] = of(log, "intercepted");
    expect(hit).toMatchObject({ projectileId: rocket!.projectileId, how: "detonate" });
    expect(off(hit!)).toBeGreaterThan(3);
    expect(off(hit!)).toBeLessThanOrEqual(SKY.range + 0.5);
    expect(it.hp).toBe(INTERCEPTOR.hp);
    expect(friend.hp).toBe(100);
  });

  test("a shell coming down on it bursts high over it, and reaches nobody under it", () => {
    const { sim, it, friend, foe } = scene();
    const shell = fling(sim, "mortar-he", foe, AT.x + 2, AT.y, 40, -0.5, 0, -42);
    const log = runTicks(sim, ticks(1.5));
    const [hit] = of(log, "intercepted");
    expect(hit).toMatchObject({ projectileId: shell.id, how: "detonate" });
    expect(hit!.z).toBeGreaterThan(8);
    expect(hit!.z).toBeLessThanOrEqual(SKY.ceiling + 0.5);
    expect(of(log, "explode")).toHaveLength(1);
    expect(friend.hp).toBe(100);
    expect(it.hp).toBe(INTERCEPTOR.hp);
  });

  test("a smoke grenade is knocked down: no cloud", () => {
    const { sim, foe } = scene();
    const g = fling(sim, "smoke", foe, 30.5, 14.5, 1.4, -14, 0, 4.5);
    const log = runTicks(sim, ticks(4));
    expect(of(log, "intercepted")[0]).toMatchObject({ projectileId: g.id, how: "destroy" });
    expect(of(log, "area")).toHaveLength(0);
  });

  test("a drone flying over it is shot down: its rounds are its owner's", () => {
    const sim = droneSim({ rules: { godMode: false, botsAi: false } });
    const owner = addAt(sim, 30.5, 30.5, { team: 0 });
    putUp(sim, "generator", owner, 36.5, 20.5);
    const it = putUp(sim, "interceptor", owner, 40.5, 20.5);
    const pilot = pilotAt(sim, 20.5, 8.5, 0, 1);
    const e = launchKit(sim, pilot);
    flyFor(sim, pilot, fly(pilot, 0, 0), 4);
    expect(e.z).toBeGreaterThan(SKY.floor);
    expect(e.z).toBeLessThan(SKY.ceiling);
    // Over the field, 5 m from it.
    e.x = 44.5;
    e.y = 23.5;
    e.vx = 0;
    e.vy = 0;
    const log = flyFor(sim, pilot, fly(pilot, 0, 0), 2);
    const hits = of(log, "hit").filter((h) => h.targetId === e.id);
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(h).toMatchObject({ targetKind: "drone", attackerId: owner.id, source: "interceptor-gun" });
    expect(of(log, "drone").some((d) => d.what === "down" && d.droneId === e.id)).toBe(true);
    expect(["fall", "wreck"]).toContain(e.mode);
    // Its tracers went up at it (and followed it a little way down).
    const tracers = of(log, "bullet").filter((b) => b.mountId === it.id);
    expect(tracers[0]!.z1).toBeGreaterThan(8);
    expect(tracers.every((b) => (b.z1 ?? 0) > SKY.floor - 0.5)).toBe(true);
    expect(of(log, "impact")).toHaveLength(0);
  });
});

describe("what it leaves alone", () => {
  test("what passes out of its reach: made out, its gun laid on it, and never fired at", () => {
    const { sim, it, foe } = scene();
    // A grenade thrown north along x = 24: 9.5 m east of it at the nearest.
    const g = fling(sim, "he", foe, 24, 22, 1.4, 0, -11, 5);
    const log = runTicks(sim, ticks(1.4));
    expect(of(log, "building").some((b) => b.what === "alert" && b.entityId === it.id)).toBe(true);
    expect(shotsOf(log, it)).toHaveLength(0);
    expect(of(log, "intercepted")).toHaveLength(0);
    expect(of(log, "explode").some((x) => x.grenadeId === g.id)).toBe(false);
    expect(gun(it).item.mag).toBe(300);
  });

  test("a drone flying further off than its reach", () => {
    const sim = droneSim({ rules: { godMode: false, botsAi: false } });
    const owner = addAt(sim, 30.5, 30.5, { team: 0 });
    putUp(sim, "generator", owner, 36.5, 20.5);
    const it = putUp(sim, "interceptor", owner, 40.5, 20.5);
    const pilot = pilotAt(sim, 20.5, 8.5, 0, 1);
    const e = launchKit(sim, pilot);
    flyFor(sim, pilot, fly(pilot, 0, 0), 4);
    e.x = 40.5 + SKY.range + 1.5;
    e.y = 20.5;
    e.vx = 0;
    e.vy = 0;
    const log = flyFor(sim, pilot, fly(pilot, 0, 0), 2);
    expect(shotsOf(log, it)).toHaveLength(0);
    expect(of(log, "hit")).toHaveLength(0);
    expect(brain(it)).toMatchObject({ target: e.id, far: true });
  });

  test("what rolls along the floor: it goes off at its feet", () => {
    const { sim, it, foe } = scene();
    const g = fling(sim, "he", foe, 20.5, 14.5, 0.06, -6, 0, 0);
    const log = runTicks(sim, ticks(2.2));
    expect(of(log, "intercepted")).toHaveLength(0);
    expect(shotsOf(log, it)).toHaveLength(0);
    const burst = of(log, "explode").find((x) => x.grenadeId === g.id)!;
    expect(burst).toBeDefined();
    expect(off(burst)).toBeLessThan(6);
    expect(it.hp).toBeLessThan(INTERCEPTOR.hp);
  });

  test("what flies behind a wall: no line to it, no round", () => {
    const sim = buildSim();
    const owner = addAt(sim, 4.5, 21.5, { team: 0 });
    // West of the yard's wall (x 24, y 3–10); the grenade flies north along its east face.
    putUp(sim, "generator", owner, 16.5, 6.5);
    const it = putUp(sim, "interceptor", owner, 20.5, 6.5);
    const foe = addAt(sim, 40.5, 20.5, { team: 1 });
    fling(sim, "he", foe, 26.5, 9.5, 1.2, 0, -6, 2.5);
    const log = runTicks(sim, ticks(0.9));
    expect(shotsOf(log, it)).toHaveLength(0);
    expect(of(log, "intercepted")).toHaveLength(0);
    expect(brain(it).target).toBe(-1);
  });

  test("its own side's grenades, and soldiers on the ground: an enemy walks up to it", () => {
    const { sim, it, friend, foe } = scene();
    fling(sim, "smoke", friend, 20.5, 14.5, 1.4, -8, 0, 4);
    sim.dispatch({ type: "teleport", id: foe.id, x: AT.x + 3, y: AT.y });
    const log = runTicks(sim, ticks(1.5));
    expect(shotsOf(log, it)).toHaveLength(0);
    expect(of(log, "intercepted")).toHaveLength(0);
    expect(foe.hp).toBe(100);
    expect(brain(it)).toMatchObject({ mode: SENTRY.rest, target: -1 });
  });
});

describe("its belt", () => {
  test("empty, it fires at nothing more: the next grenade lands", () => {
    const { sim, it, friend, foe } = scene();
    gun(it).item.mag = 1;
    fling(sim, "smoke", foe, 30.5, 14.5, 1.4, -14, 0, 4.5);
    const first = runTicks(sim, ticks(2));
    expect(of(first, "intercepted")).toHaveLength(1);
    expect(gun(it).item.mag).toBe(0);
    expect(of(first, "building").filter((b) => b.what === "empty")).toHaveLength(1);
    fling(sim, "he", foe, 30.5, 14.5, 1.4, -14, 0, 4.5);
    const second = runTicks(sim, ticks(2.5));
    expect(of(second, "intercepted")).toHaveLength(0);
    expect(shotsOf(second, it)).toHaveLength(0);
    expect(of(second, "dryfire")).toHaveLength(0);
    expect(friend.hp).toBeLessThan(100);
  });

  test("two from two sides: its gun is brought round from one to the other, never on both at once", () => {
    const { sim, it, friend, foe } = scene();
    // One from the north, one from the east a moment behind it.
    const a = fling(sim, "he", foe, AT.x, AT.y - 13, 1.4, 0, 11.4, 4.5);
    const b = fling(sim, "he", foe, 30.5, 14.5, 1.4, -14, 0, 4.5);
    const log = runTicks(sim, ticks(2));
    const hits = of(log, "intercepted");
    expect(hits.map((h) => h.projectileId)).toEqual([a.id, b.id]);
    // The second waits for its gun to come off the first and to react anew (a burst under way goes on as it turns).
    expect(hits[1]!.at - hits[0]!.at).toBeGreaterThanOrEqual(ticks(WORK.react) - 1);
    expect(shotsOf(log, it).length % 6).toBe(0);
    expect(shotsOf(log, it).length).toBeLessThanOrEqual(12);
    for (const h of hits) expect(off(h)).toBeGreaterThan(4);
    expect(friend.hp).toBe(100);
  });

  test("two flying together in its line: one burst may take both", () => {
    const { sim, it, foe } = scene();
    const a = fling(sim, "smoke", foe, 30.5, 14.5, 1.4, -14, 0, 4.5);
    const b = fling(sim, "smoke", foe, 31.5, 15, 1.4, -14, 0, 4.5);
    const log = runTicks(sim, ticks(2));
    expect(of(log, "intercepted").map((h) => h.projectileId)).toEqual([a.id, b.id]);
    expect(shotsOf(log, it).length).toBeLessThanOrEqual(12);
    void TICK_DT;
  });
});
