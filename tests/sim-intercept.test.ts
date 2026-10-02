/**
 * What flies, shot out of the air (sim/projectiles/intercept.ts; `ProjectileDef.intercept`, `HitscanAction.flak`):
 * the mechanic by itself, with a test's own flak gun in a soldier's hands — a round of it sets a grenade off where it
 * flies or knocks it down, by what the grenade's definition says; every other gun's rounds pass it as ever; what is
 * not in the air, or a friend's, or says nothing, is not struck; and a burst up in the air reaches a body under it
 * only as far as that body's top is below it.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS, PROJECTILES } from "../src/sim/content";
import type { HitscanAction, ItemDef } from "../src/sim/items/types";
import { ALOFT, aloft, intercept } from "../src/sim/projectiles/intercept";
import { PROJECTILE, spawnProjectile, type ProjectileEntity } from "../src/sim/projectiles/projectile";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { addAt, arm, cmd, of, rangeSim, runTicks, setRules, type Logged } from "./sim-fixtures";
import { shipped, withTestDefs } from "./test-defs";

const CARBINE = ITEMS.get("carbine");
/** The carbine with a proximity fuze on its rounds — what flies within 0.3 m of one is struck — and a reach of 12 m. */
const FLAK_GUN: ItemDef = { ...CARBINE, id: "test-flak-gun", name: "Test flak gun", fire: { ...(CARBINE.fire as HitscanAction), range: 12, flak: { pad: 0.3 } } };
withTestDefs(ITEMS, FLAK_GUN);

/** A shooter of team 0 at (10.5, 4.5) facing east with `gun` up, and an enemy far behind it who owns what flies. */
function scene(gun = FLAK_GUN.id, rules: Parameters<typeof rangeSim>[0] = {}) {
  const sim = rangeSim({ ...rules, rules: { infiniteAmmo: true, ...rules.rules } });
  const shooter = addAt(sim, 10.5, 4.5, { team: 0 });
  arm(sim, shooter, gun);
  const thrower = addAt(sim, 3.5, 2.5, { team: 1 });
  return { sim, shooter, thrower };
}

/** Something of `def` in the air `ahead` m east of the shooter's spot, `z` m up, hanging there for a tick: `owner`'s. */
function fly(sim: Sim, def: string, owner: Soldier, ahead = 6, z = 1.2, vz = 2): ProjectileEntity {
  return spawnProjectile(sim, { def, item: def, owner: owner.id, team: owner.team, x: 10.5 + ahead, y: 4.5, z, vx: 0, vy: 0, vz });
}

/** The shooter fires one round east (through `aimZ` m up at 6 m, when given). */
const fire = (sim: Sim, s: Soldier, aimZ?: number): Logged[] => runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 6, buttons: BUTTON.Fire, ...(aimZ !== undefined ? { aimZ } : {}) })]]));
const inFlight = (sim: Sim): readonly ProjectileEntity[] => sim.world.all(PROJECTILE);

describe("the definitions", () => {
  test("what a round does to each of the game's projectiles is said by the projectile: explosives go off, canisters are spent, the rest fly on", () => {
    const by = (how: string | undefined): string[] => shipped(PROJECTILES.all).filter((p) => p.intercept === how).map((p) => p.id);
    expect(by("detonate")).toEqual(["he", "flash", "rpg-rocket", "40mm-he", "mortar-he", "drone-he", "spotter-shell"]);
    expect(by("destroy")).toEqual(["smoke", "mortar-smoke", "molotov", "gas-grenade", "freeze-grenade"]);
    // No gun of the game's own looks for what flies but the ones that say so.
    for (const d of shipped(ITEMS.all)) if (d.fire?.kind === "hitscan" && d.fire.flak) expect(d.tags).toContain("flak");
  });
});

describe("a round of a gun that looks for what flies", () => {
  test("sets an HE grenade off where it flies: its burst is up there, and its thrower's", () => {
    const { sim, shooter, thrower } = scene();
    const g = fly(sim, "he", thrower, 6, 1.2);
    const log = fire(sim, shooter);
    const [hit] = of(log, "intercepted");
    expect(hit).toMatchObject({ projectileId: g.id, def: "he", ownerId: thrower.id, attackerId: shooter.id, source: FLAK_GUN.id, how: "detonate", x: 16.5, y: 4.5 });
    expect(hit!.z).toBeCloseTo(1.2, 9);
    expect(hit!.mountId).toBeUndefined();
    expect(of(log, "explode")).toHaveLength(1);
    expect(of(log, "explode")[0]).toMatchObject({ grenadeId: g.id, ownerId: thrower.id, x: 16.5, y: 4.5, item: "he" });
    expect(of(log, "explode")[0]!.z).toBeCloseTo(1.2, 9);
    expect(of(log, "entityEnd").find((e) => e.entityId === g.id)).toMatchObject({ reason: "went-off" });
    expect(inFlight(sim)).toHaveLength(0);
    // The round ended on it: its tracer stops there, and nothing struck the ground.
    expect(of(log, "bullet")[0]!.x1).toBeLessThan(16.6);
    expect(of(log, "impact")).toHaveLength(0);
  });

  test("knocks a smoke grenade down, spent: no cloud ever starts", () => {
    const { sim, shooter, thrower } = scene();
    const g = fly(sim, "smoke", thrower);
    const log = [...fire(sim, shooter), ...runTicks(sim, 200)];
    expect(of(log, "intercepted")[0]).toMatchObject({ projectileId: g.id, how: "destroy" });
    expect(of(log, "entityEnd").find((e) => e.entityId === g.id)).toMatchObject({ reason: "shot-down" });
    expect(of(log, "area")).toHaveLength(0);
    expect(of(log, "explode")).toHaveLength(0);
  });

  test("strikes within its fuze's reach of it, in plan and in height — and misses what is further off its line", () => {
    for (const [dy, z, struck] of [[0.25, 1.2, true], [0, 1.45, true], [0, 0.95, true], [0.6, 1.2, false], [0, 1.9, false]] as const) {
      const { sim, shooter, thrower } = scene();
      const g = spawnProjectile(sim, { def: "he", item: "he", owner: thrower.id, team: thrower.team, x: 16.5, y: 4.5 + dy, z, vx: 0, vy: 0, vz: 2 });
      const log = fire(sim, shooter);
      expect({ dy, z, struck: of(log, "intercepted").some((i) => i.projectileId === g.id) }).toEqual({ dy, z, struck });
    }
  });

  test("aimed up, meets what flies overhead; and a round of it that ends in the air strikes no ground", () => {
    const { sim, shooter, thrower } = scene();
    const g = fly(sim, "he", thrower, 6, 5);
    const log = fire(sim, shooter, 5.06);
    expect(of(log, "intercepted")[0]).toMatchObject({ projectileId: g.id });
    expect(of(log, "explode")[0]!.z).toBeCloseTo(5, 9);
    // A round at nothing runs out of range up there, and is spent: no dust under it.
    const up = scene();
    const miss = fire(up.sim, up.shooter, 5);
    expect(of(miss, "bullet")).toHaveLength(1);
    expect(of(miss, "bullet")[0]!.z1).toBeGreaterThan(5);
    expect(of(miss, "impact")).toHaveLength(0);
    // Aimed at the floor, it strikes the floor as any round does.
    const down = scene();
    expect(of(fire(down.sim, down.shooter, 0), "impact")).toHaveLength(1);
    // (An ordinary round that runs out of range comes down on the ground under it.)
    const plain = scene("carbine");
    expect(of(fire(plain.sim, plain.shooter, 5), "impact")).toHaveLength(1);
  });
});

describe("what is not struck", () => {
  test("every other gun's rounds pass what flies, as ever", () => {
    const { sim, shooter, thrower } = scene("carbine");
    const g = fly(sim, "he", thrower);
    const log = fire(sim, shooter);
    expect(of(log, "intercepted")).toHaveLength(0);
    expect(of(log, "explode")).toHaveLength(0);
    expect(inFlight(sim).map((p) => p.id)).toEqual([g.id]);
    expect(of(log, "bullet")[0]!.x1).toBeGreaterThan(20);
  });

  test("what is not in the air: a grenade lying on the floor, or rolling along it", () => {
    const { sim, shooter, thrower } = scene();
    const low = spawnProjectile(sim, { def: "he", item: "he", owner: thrower.id, team: thrower.team, x: 16.5, y: 4.5, z: ALOFT - 0.15, vx: 0, vy: 0, vz: 0 });
    expect(aloft(sim, low)).toBe(false);
    // (Aimed down at it: the round's line passes through where it lies.)
    const log = fire(sim, shooter, low.z);
    expect(of(log, "intercepted")).toHaveLength(0);
    expect(inFlight(sim)).toHaveLength(1);
    const high = fly(sim, "he", thrower, 6, ALOFT + 0.2);
    expect(aloft(sim, high)).toBe(true);
  });

  test("a friend's and the shooter's own, unless friendly fire is on — its own never", () => {
    const { sim, shooter } = scene();
    const friend = addAt(sim, 3.5, 6.5, { team: 0 });
    fly(sim, "he", friend);
    expect(of(fire(sim, shooter), "intercepted")).toHaveLength(0);
    setRules(sim, { friendlyFire: true });
    // (The trigger wants letting go between rounds.)
    runTicks(sim, 12);
    expect(of(fire(sim, shooter), "intercepted")).toHaveLength(1);
    runTicks(sim, 12);
    const own = fly(sim, "he", shooter);
    expect(of(fire(sim, shooter), "intercepted")).toHaveLength(0);
    expect(inFlight(sim).map((p) => p.id)).toContain(own.id);
  });

  test("a projectile whose definition says nothing: a satchel charge flies on", () => {
    const { sim, shooter, thrower } = scene();
    expect(PROJECTILES.get("satchel").intercept).toBeUndefined();
    const g = fly(sim, "satchel", thrower);
    expect(of(fire(sim, shooter), "intercepted")).toHaveLength(0);
    expect(inFlight(sim).map((p) => p.id)).toEqual([g.id]);
    expect(intercept(sim, g.id, { attackerId: shooter.id, source: FLAK_GUN.id, mountId: -1 })).toBe(false);
  });
});

describe("a burst up in the air", () => {
  test("reaches a body under it only as far as its top is below it: high overhead, it hurts nobody", () => {
    const blown = (z: number, shot: boolean): number => {
      const { sim, shooter, thrower } = scene();
      const under = addAt(sim, 16.5, 4.5, { team: 0 });
      void shooter;
      // (A grenade with a tick of fuse left, or one shot out of the air, right over its head.)
      const g = spawnProjectile(sim, { def: "he", item: "he", owner: thrower.id, team: thrower.team, x: 16.5, y: 4.5, z, vx: 0, vy: 0, vz: 0, fuse: 1 / 64 });
      if (shot) intercept(sim, g.id, { attackerId: shooter.id, source: FLAK_GUN.id, mountId: -1 });
      else runTicks(sim, 2);
      return 100 - under.hp;
    };
    // By its fuse, a blast is as far as it is in plan: overhead, whole (the rule every blast keeps).
    expect(blown(7, false)).toBeGreaterThan(80);
    // Shot out of the air at the same place: more than its radius over the body's head, an HE's burst reaches nothing.
    expect(blown(7, true)).toBe(0);
    // Lower, it reaches it — less than on the floor beside it.
    const low = blown(3, true);
    expect(low).toBeGreaterThan(20);
    expect(low).toBeLessThan(blown(3, false));
  });
});
