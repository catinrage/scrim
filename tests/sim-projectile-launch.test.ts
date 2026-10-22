/**
 * Launching (foundation P4.2, sim/projectiles/launch.ts, sim/items/
 * projectile.ts) with test-only launchers: a launcher item fires through the
 * trigger gate — `shot`, then `launch` of what its ammunition names; its
 * pitch is level (an RPG, rising toward a given aim height) or solved to come
 * down on the aim point (a 40 mm's low arc, a mortar's high one); the arc a
 * launcher shows is the flight; a shell announces itself (`incoming`) before
 * it strikes; and it is all deterministic.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { hashValue } from "../src/sim/hash";
import { held } from "../src/sim/items/inventory";
import { launchProjectile, predictLaunch, reachAt, solvePitch } from "../src/sim/projectiles/launch";
import type { ProjectileEntity } from "../src/sim/projectiles/projectile";
import { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { GL, MORTAR, ROCKET, ROUND_40MM, RPG, SHELL, SKIPPER, SLUG, useProjectileFixtures } from "./projectile-fixtures";
import { addAt, arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { FIELD } from "./sim-yards";
import { grenades } from "./world-fixtures";

useProjectileFixtures();

const DEG = Math.PI / 180;

/** A soldier on the open field with launcher `item` in hand, aiming east at `dist` m. */
function launcherSim(item: string, x = 5.5, y = 20.5): { sim: Sim; s: ReturnType<typeof addAt> } {
  const sim = new Sim(FIELD, { seed: 11, rules: { infiniteAmmo: false } });
  const s = addAt(sim, x, y);
  arm(sim, s, item);
  return { sim, s };
}

/** Fire once (a fresh press) aiming east at `dist` m, then fly `seconds`: every event. */
function shoot(sim: Sim, id: number, dist: number, seconds: number, extra: Partial<Parameters<typeof cmd>[0]> = {}): Logged[] {
  const aim = { aimAngle: 0, aimDist: dist, ...extra };
  return runTicks(sim, Math.round(seconds / TICK_DT), (i) => new Map([[id, cmd({ ...aim, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
}

describe("a launcher item", () => {
  test("fires through the trigger gate: a shot, then a launch of what its ammunition names; a round spent", () => {
    const { sim, s } = launcherSim(GL.id);
    const log = shoot(sim, s.id, 25, 0.1);
    const shot = of(log, "shot")[0]!;
    const launch = of(log, "launch")[0]!;
    expect(shot).toMatchObject({ soldierId: s.id, weapon: GL.id, mag: 2, tracer: false });
    expect(launch).toMatchObject({ soldierId: s.id, def: ROUND_40MM.id, item: GL.id, x: shot.x, y: shot.y, z: shot.z });
    expect(Math.hypot(launch.vx, launch.vy, launch.vz)).toBeCloseTo(76, 9);
    expect(held(s)!.mag).toBe(2);
    expect(grenades(sim).map((p) => p.id)).toEqual([launch.projectileId]);
    // Once it has cycled (60 rpm), the next round loaded is a slug: that is what flies.
    runTicks(sim, 64);
    held(s)!.ammo = "test-slug-round";
    const next = shoot(sim, s.id, 25, 0.1).filter((e) => e.type === "launch");
    expect(next).toEqual([expect.objectContaining({ def: SLUG.id, item: GL.id })]);
  });

  test("its pitch is solved to come down on the aim point: the low arc for a grenade launcher, the high for a mortar", () => {
    for (const dist of [10, 25, 45]) {
      const low = solvePitch(ROUND_40MM, 76, 1.2, dist, 0, "low");
      expect(reachAt(ROUND_40MM, 76, low, 1.2, 0)).toBeCloseTo(dist, 3);
      expect(low).toBeLessThan(20 * DEG);
    }
    for (const dist of [15, 30, 60]) {
      const high = solvePitch(SHELL, 40, 1.2, dist, 0, "high");
      expect(reachAt(SHELL, 40, high, 1.2, 0)).toBeCloseTo(dist, 3);
      expect(high).toBeGreaterThan(60 * DEG);
    }
    // Closer than its steepest arc comes down (PITCH.max), a mortar shell lands past the aim point.
    expect(reachAt(SHELL, 40, solvePitch(SHELL, 40, 1.2, 5, 0, "high"), 1.2, 0)).toBeGreaterThan(5);
    // Beyond its reach: its farthest arc, falling short.
    const far = solvePitch(SHELL, 40, 1.2, 1000, 0, "high");
    expect(reachAt(SHELL, 40, far, 1.2, 0)).toBeLessThan(1000);
    expect(far).toBeGreaterThan(30 * DEG);
    expect(far).toBeLessThan(46 * DEG);
  });

  test("on open ground a 40 mm round lands on the aim point, and a mortar shell drops onto it from above", () => {
    for (const [item, dist, maxErr] of [[GL.id, 20, 0.05], [GL.id, 40, 0.05], [MORTAR.id, 30, 0.1], [MORTAR.id, 50, 0.1]] as const) {
      const { sim, s } = launcherSim(item);
      const log = shoot(sim, s.id, dist, 12);
      const boom = of(log, "explode")[0];
      expect({ item, dist, went: boom !== undefined }).toEqual({ item, dist, went: true });
      expect(Math.hypot(boom!.x - (s.x + dist), boom!.y - s.y)).toBeLessThan(maxErr);
    }
  });

  test("the arc a launcher shows is its flight, tick for tick", () => {
    const { sim, s } = launcherSim(GL.id);
    const log = shoot(sim, s.id, 30, TICK_DT);
    const launch = of(log, "launch")[0]!;
    const p = grenades(sim)[0]!;
    const arc = predictLaunch(sim.map, ROUND_40MM, launch);
    // It flew its first tick as it left: the arc's second point.
    for (let i = 1; i < arc.points.length && sim.world.get(p.id); i++) {
      expect(p.x).toBeCloseTo(arc.points[i]!.x, 9);
      expect(p.y).toBeCloseTo(arc.points[i]!.y, 9);
      expect(p.z).toBeCloseTo(arc.points[i]!.z, 9);
      runTicks(sim, 1);
    }
    expect(arc.struck).toBe(true);
    expect(arc.x).toBeCloseTo(s.x + 30, 1);
  });

  test("a level launcher leaves along the aim from the muzzle; toward a given aim height it rises to it", () => {
    const { sim, s } = launcherSim(RPG.id);
    const flat = of(shoot(sim, s.id, 12, TICK_DT), "launch")[0]!;
    expect(flat.vz).toBe(0);
    expect(flat.vx).toBeCloseTo(25, 9);
    const { sim: sim2, s: s2 } = launcherSim(RPG.id);
    const up = of(shoot(sim2, s2.id, 12, TICK_DT, { aimZ: 4 }), "launch")[0]!;
    expect(Math.atan2(up.vz, up.vx)).toBeCloseTo(Math.atan2(4 - up.z, 12 - (up.x - s2.x)), 9);
  });
});

describe("incoming", () => {
  test("a shell announces itself once, `incoming` s before it strikes, where it will", () => {
    const { sim, s } = launcherSim(MORTAR.id);
    const log = shoot(sim, s.id, 45, 12);
    const incoming = of(log, "incoming");
    const boom = of(log, "explode")[0]!;
    expect(incoming).toHaveLength(1);
    const call = incoming[0]!;
    expect(call).toMatchObject({ def: SHELL.id, item: MORTAR.id, ownerId: s.id });
    expect((boom.at - call.at) * TICK_DT).toBeCloseTo(SHELL.incoming!, 1);
    expect(Math.abs((boom.at - call.at) * TICK_DT - call.eta)).toBeLessThanOrEqual(TICK_DT);
    expect(Math.hypot(call.x - boom.x, call.y - boom.y)).toBeLessThan(0.05);
  });

  test("what never announces itself: a grenade, a round without `incoming`", () => {
    const { sim, s } = launcherSim(GL.id);
    expect(of(shoot(sim, s.id, 30, 3), "incoming")).toHaveLength(0);
  });
});

describe("determinism", () => {
  /** A scripted barrage: a 40 mm, a mortar shell, a rocket, a skipping slug and a dud, among soldiers. */
  function barrage(): { sim: Sim; hashes: number[] } {
    const sim = new Sim(FIELD, { seed: 99, rules: { friendlyFire: true } });
    const g = addAt(sim, 5.5, 20.5);
    addAt(sim, 30.5, 22.5, { team: 1 });
    addAt(sim, 40.5, 18.5, { team: 1 });
    arm(sim, g, GL.id);
    const at = (x: number, y: number, z: number, vx: number, vy: number, vz: number, def: string): ProjectileEntity =>
      launchProjectile(sim, { def, item: "test-gl", owner: g.id, team: 0, x, y, z, vx, vy, vz, soldierId: g.id })!;
    at(5.5, 25.5, 1.2, 40, 2, 30, SHELL.id);
    at(5.5, 15.5, 1.2, 25, 1, 0, ROCKET.id);
    at(5.5, 30.5, 1, 60 * Math.cos(8 * DEG), 0, -60 * Math.sin(8 * DEG), SKIPPER.id);
    at(5.5, 10.5, 1.2, 60, 0, -20, ROUND_40MM.id);
    const hashes: number[] = [];
    for (let i = 0; i < 640; i++) {
      sim.step(new Map([[g.id, cmd({ aimAngle: 0.1, aimDist: 30, buttons: i % 80 === 0 ? BUTTON.Fire : 0 })]]));
      hashes.push(sim.stateHash());
    }
    return { sim, hashes };
  }

  test("two sims of the same launches hash the same every tick; the state stays plain data", () => {
    const a = barrage();
    const b = barrage();
    expect(a.hashes).toEqual(b.hashes);
    expect(hashValue(JSON.parse(JSON.stringify(a.sim.state)))).toBe(a.sim.stateHash());
  });
});
