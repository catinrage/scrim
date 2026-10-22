/**
 * The swept motions (foundation P4.2, sim/projectiles/flight.ts,
 * motion-swept.ts, motion-rocket.ts) with test-only definitions: the
 * ballistic flight's exactness; arming — a strike before it is a dud that
 * tumbles, never goes off and is gone once it has lain a while; impact on
 * floors, walls, roofs and bodies; a single skip; no tunnelling at 150 m/s
 * through a one-tile wall; the rocket's motor and wobble; a proximity fuze;
 * a bottle breaking at its first contact (the bounce motion's impact); and
 * blasts shoving duds, never a round in flight.
 */
import { describe, expect, test } from "bun:test";
import { PROJECTILES } from "../src/sim/content";
import { integrateBallistic, predictFlight, type FlightBody } from "../src/sim/projectiles/flight";
import { launchProjectile } from "../src/sim/projectiles/launch";
import { integrateRocket, thrustShare, wobblePhase } from "../src/sim/projectiles/motion-rocket";
import { STRIKE_GAP } from "../src/sim/projectiles/motion-bounce";
import { DUD_LINGER, type ProjectileEntity } from "../src/sim/projectiles/projectile";
import type { ProjectileDef } from "../src/sim/projectiles/types";
import { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { throwArc } from "../src/sim/projectiles/throw";
import { BOTTLE, BOTTLE_ITEM, PROX, ROCKET, ROUND_40MM, SHELL, SKIPPER, SLUG, useProjectileFixtures } from "./projectile-fixtures";
import { addAt, arm, cmd, hold, of, runTicks, type Logged } from "./sim-fixtures";
import { FIELD, PHYS } from "./sim-yards";
import { addGrenade, grenades } from "./world-fixtures";
import { BUTTON, type Command } from "../src/sim/command";
import { onAim, onReach } from "./grid-fixtures";

useProjectileFixtures();

const DEG = Math.PI / 180;
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** Launch `def` from (x, y, z) at `speed` along `yaw`, pitched `pitch` (a sandbox action: the next id). */
function fire(sim: Sim, def: ProjectileDef, x: number, y: number, z: number, speed: number, yaw: number, pitch: number, owner = -1): ProjectileEntity {
  const h = speed * Math.cos(pitch);
  return launchProjectile(sim, { def: def.id, item: "test-gl", owner, team: 0, x, y, z, vx: Math.cos(yaw) * h, vy: Math.sin(yaw) * h, vz: speed * Math.sin(pitch), angle: yaw, soldierId: owner })!;
}

/** Step until `p` leaves the world (or `seconds` pass), with `commands` each tick: the log, and where it was each tick. */
function follow(sim: Sim, p: ProjectileEntity, seconds: number, commands?: () => ReadonlyMap<number, Command>): { log: Logged[]; path: { x: number; y: number; z: number }[] } {
  const log: Logged[] = [];
  const path: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < ticks(seconds) && sim.world.get(p.id); i++) {
    log.push(...runTicks(sim, 1, commands));
    path.push({ x: p.x, y: p.y, z: p.z });
  }
  return { log, path };
}

const flight = (x: number, y: number, z: number, vx: number, vy: number, vz: number): FlightBody => ({ x, y, z, vx, vy, vz, bounces: 0, travelled: 0 });

describe("ballistic flight", () => {
  test("gravity and drag solved exactly: a tick flies what two half ticks do; no drag is the parabola", () => {
    const a = flight(0, 0, 1, 50, 10, 20);
    const b = flight(0, 0, 1, 50, 10, 20);
    integrateBallistic(ROUND_40MM, a, 0, TICK_DT);
    integrateBallistic(ROUND_40MM, b, 0, TICK_DT / 2);
    integrateBallistic(ROUND_40MM, b, TICK_DT / 2, TICK_DT / 2);
    for (const k of ["x", "y", "z", "vx", "vy", "vz"] as const) expect(a[k]).toBeCloseTo(b[k], 12);
    const c = flight(0, 0, 1, 50, 0, 20);
    for (let i = 0; i < 64; i++) integrateBallistic(SLUG, c, i * TICK_DT, TICK_DT);
    expect(c.x).toBeCloseTo(50, 10);
    expect(c.z).toBeCloseTo(1 + 20 - 0.5 * 9.8, 10);
    expect(c.vz).toBeCloseTo(20 - 9.8, 10);
  });

  test("an armed round goes off where it strikes the floor: where its flight said, a hair above it", () => {
    const sim = new Sim(FIELD, { seed: 1 });
    // Down a little: it lands on the sand some 19 m off, armed at 12 m.
    const p = fire(sim, ROUND_40MM, 5.5, 20.5, 1.2, 60, 0, -2 * DEG);
    const said = predictFlight(sim.map, ROUND_40MM, p, integrateBallistic, 0, 5);
    expect(said.struck).toBe(true);
    const { log } = follow(sim, p, 5);
    const boom = of(log, "explode")[0]!;
    expect(boom).toMatchObject({ grenadeId: p.id, radius: 3.5, item: "test-gl" });
    expect(boom.x).toBeCloseTo(said.x, 6);
    expect(boom.y).toBeCloseTo(said.y, 6);
    expect(boom.z).toBeCloseTo(STRIKE_GAP, 9);
    expect(p.travelled).toBeGreaterThan(ROUND_40MM.arm!.distance);
    expect(of(log, "entityEnd")).toEqual([expect.objectContaining({ entityId: p.id, reason: "went-off" })]);
  });

  test("before it arms it is a dud: it strikes, tumbles on, never goes off, and is gone once it has lain DUD_LINGER s", () => {
    const sim = new Sim(FIELD, { seed: 1 });
    // Down at the floor 4 m off: struck at ~4 m, armed only at 12 m.
    const p = fire(sim, ROUND_40MM, 5.5, 20.5, 1.2, 60, 0, -17 * DEG);
    const { log } = follow(sim, p, DUD_LINGER + 3);
    expect(of(log, "explode")).toHaveLength(0);
    expect(of(log, "bounce").length).toBeGreaterThan(0);
    expect(of(log, "bounce")[0]).toMatchObject({ grenadeId: p.id, kind: "test-gl", surface: "sand" });
    expect(p.dudAt).toBeGreaterThan(0);
    expect(p.armed).toBe(false);
    expect(of(log, "rest")).toHaveLength(1);
    const gone = of(log, "entityEnd")[0]!;
    expect(gone).toMatchObject({ entityId: p.id, reason: "expired" });
    expect(gone.at * TICK_DT).toBeGreaterThanOrEqual(p.dudAt + DUD_LINGER - 1e-9);
    expect(grenades(sim)).toHaveLength(0);
  });

  test("it strikes a standing body in its path — not a crouched one it passes over — and the blast hurts it", () => {
    for (const crouched of [false, true]) {
      const sim = new Sim(FIELD, { seed: 1, rules: { friendlyFire: true } });
      const s = addAt(sim, 30.5, 20.5, { team: 1 });
      const stance = () => new Map([[s.id, cmd({ buttons: crouched ? BUTTON.Crouch : 0 })]]);
      runTicks(sim, 16, stance);
      // Level at 1.5 m: over a crouched body (its top 1.2 m), into a standing one.
      const p = fire(sim, SLUG, 5.5, 20.5, 1.5, 150, 0, 0);
      const { path } = follow(sim, p, 1, stance);
      const end = path.at(-1)!;
      if (crouched) expect(end.x).toBeGreaterThan(40);
      else expect(end.x).toBeCloseTo(30.5 - s.radius - SLUG.radius - STRIKE_GAP, 1);
    }
    const sim = new Sim(FIELD, { seed: 1 });
    const s = addAt(sim, 30.5, 20.5, { team: 1 });
    const p = fire(sim, ROUND_40MM, 5.5, 20.5, 1, 76, 0, 0);
    const { log } = follow(sim, p, 1);
    expect(of(log, "explode")).toHaveLength(1);
    expect(of(log, "hit")).toEqual([expect.objectContaining({ targetId: s.id, source: "test-gl" })]);
  });

  test("the body it starts inside of (its launcher's) is not struck", () => {
    const sim = new Sim(FIELD, { seed: 1 });
    const s = addAt(sim, 5.5, 20.5);
    const p = fire(sim, SLUG, s.x, s.y, 1.2, 80, 0, 0, s.id);
    const { log, path } = follow(sim, p, 1);
    // Out of its launcher and on until it drops to the sand, 40 m off.
    expect(path.at(-1)!.x).toBeGreaterThan(40);
    expect(path.at(-1)!.z).toBeCloseTo(STRIKE_GAP, 9);
    expect(of(log, "entityEnd")).toEqual([expect.objectContaining({ entityId: p.id, reason: "went-off" })]);
  });

  test("a shallow strike skips once and flies on; a steep one strikes", () => {
    const sim = new Sim(FIELD, { seed: 1 });
    const shallow = fire(sim, SKIPPER, 5.5, 20.5, 1, 60, 0, -8 * DEG);
    const a = follow(sim, shallow, 3);
    expect(of(a.log, "bounce")).toHaveLength(1);
    expect(shallow.bounces).toBe(1);
    expect(a.path.at(-1)!.x).toBeGreaterThan(20);
    expect(of(a.log, "entityEnd")).toEqual([expect.objectContaining({ entityId: shallow.id, reason: "went-off" })]);
    const steep = fire(sim, SKIPPER, 5.5, 22.5, 1, 60, 0, -45 * DEG);
    const b = follow(sim, steep, 1);
    expect(of(b.log, "bounce")).toHaveLength(0);
    expect(steep.bounces).toBe(0);
    expect(b.path.at(-1)!.x).toBeLessThan(7);
  });

  test("no tunnelling at 150 m/s through a one-tile wall, at any angle and height", () => {
    // The physics yard's tall wall: x 16, y 4–9, 3 m.
    for (let i = 0; i <= 40; i++) {
      const yaw = -0.85 + (1.7 * i) / 40;
      for (const z of [0.4, 1.4, 2.5]) {
        const sim = new Sim(PHYS, { seed: 1 });
        const p = fire(sim, SLUG, 14.5, 6.5, z, 150, yaw, 0);
        let prevX = p.x;
        let prevY = p.y;
        const { path } = follow(sim, p, 0.5);
        for (const at of path) {
          // Past the wall only round its ends (y < 4 or y > 10).
          if (at.x > 16 && prevX <= 16) expect({ i, z, round: at.y < 4 || at.y > 10 || prevY < 4 || prevY > 10 }).toEqual({ i, z, round: true });
          prevX = at.x;
          prevY = at.y;
        }
      }
    }
  });

  test("a rocket at full speed (130 m/s) goes off at the wall's face; unarmed it bounces back as a dud", () => {
    // Every one of them into the wall (its ends are at y 4 and 10: within ±0.15 rad from 13.5 m off, wobble and all).
    for (let i = 0; i <= 20; i++) {
      const yaw = -0.15 + (0.3 * i) / 20;
      const sim = new Sim(PHYS, { seed: 1 });
      const p = fire(sim, ROCKET, 2.5, 6.5, 1.2, 129, yaw, 0);
      const { log, path } = follow(sim, p, 1);
      for (const at of path) expect(at.x).toBeLessThan(16);
      const boom = of(log, "explode")[0]!;
      expect(boom.x).toBeCloseTo(16 - STRIKE_GAP, 6);
    }
    const sim = new Sim(PHYS, { seed: 1 });
    const dud = fire(sim, ROCKET, 14.5, 6.5, 1.2, 129, 0, 0);
    const { log, path } = follow(sim, dud, 2);
    expect(of(log, "explode")).toHaveLength(0);
    for (const at of path) expect(at.x).toBeLessThan(16);
    expect(dud.dudAt).toBeGreaterThanOrEqual(0);
    expect(dud.vx).toBeLessThanOrEqual(0);
  });

  test("a shell falling on an arcade goes off on its roof, not under it", () => {
    const sim = new Sim(PHYS, { seed: 1 });
    const p = fire(sim, SHELL, 5.5, 10.5, 30, 50, 0, -90 * DEG);
    const { log } = follow(sim, p, 2);
    const boom = of(log, "explode")[0]!;
    expect(boom.z).toBeCloseTo(2.2 + STRIKE_GAP, 6);
  });
});

describe("the rocket", () => {
  test("its motor pushes it to its top speed along its heading, then it coasts; thrustShare says when it burns", () => {
    const b = flight(0, 0, 1.2, 25, 0, 0);
    let t = 0;
    for (; t < ROCKET.thrust!.burn - 1e-9; t += TICK_DT) {
      expect(thrustShare(ROCKET, t)).toBe(1);
      integrateRocket(ROCKET, b, t, TICK_DT, 0);
      expect(Math.hypot(b.vx, b.vy, b.vz)).toBeLessThanOrEqual(ROCKET.thrust!.top + 1e-9);
    }
    expect(Math.hypot(b.vx, b.vy, b.vz)).toBeGreaterThan(ROCKET.thrust!.top - 1);
    expect(thrustShare(ROCKET, t)).toBe(0);
    const level = Math.hypot(b.vx, b.vy);
    for (let k = 0; k < 64; k++, t += TICK_DT) integrateRocket(ROCKET, b, t, TICK_DT, 0);
    // A second of coasting: drag and gravity only (the level speed falls by the drag alone).
    expect(Math.hypot(b.vx, b.vy)).toBeCloseTo(level * Math.exp(-ROCKET.drag), 9);
    expect(thrustShare(ROUND_40MM, 0)).toBe(0);
  });

  test("it wobbles a little, in a phase of its own: the same id flies the same, another a little otherwise", () => {
    const run = (phase: number): FlightBody => {
      const b = flight(0, 0, 1.2, 25, 0, 0);
      for (let i = 0; i < 64; i++) integrateRocket(ROCKET, b, i * TICK_DT, TICK_DT, phase);
      return b;
    };
    const a = run(wobblePhase(7));
    expect(run(wobblePhase(7))).toEqual(a);
    const b = run(wobblePhase(8));
    expect(Math.abs(a.y - b.y) + Math.abs(a.z - b.z)).toBeGreaterThan(0.01);
    // A little: under a metre off its line after about 90 m.
    expect(a.x).toBeGreaterThan(80);
    expect(Math.abs(a.y)).toBeLessThan(1);
  });
});

describe("triggers", () => {
  test("a proximity fuze goes off by a body once armed; not by one it passes far, nor before it arms", () => {
    const run = (offset: number, from: number) => {
      const sim = new Sim(FIELD, { seed: 1 });
      const s = addAt(sim, 30.5, 20.5 + offset, { team: 1 });
      const p = fire(sim, PROX, from, 20.5, 1, 20, 0, 0);
      return { s, ...follow(sim, p, 1.5) };
    };
    const near = run(1, 10.5);
    expect(of(near.log, "explode")).toHaveLength(1);
    expect(near.path.at(-1)!.x).toBeLessThan(30.5);
    expect(of(run(2.5, 10.5).log, "explode")).toHaveLength(0);
    // Launched 1 m short of it: within 1.5 m before it has flown its 3 m, and past it by then.
    expect(of(run(1, 29.5).log, "explode")).toHaveLength(0);
  });

  test("a bottle (the bounce motion, impact) breaks at its first contact: no bounce, no rest", () => {
    const sim = new Sim(FIELD, { seed: 1 });
    const p = launchProjectile(sim, { def: BOTTLE.id, item: "test-gl", owner: -1, team: 0, x: 5.5, y: 20.5, z: 1.2, vx: 8, vy: 0, vz: 2, soldierId: -1 })!;
    const { log, path } = follow(sim, p, 3);
    expect(of(log, "entityEnd")).toEqual([expect.objectContaining({ entityId: p.id, reason: "went-off" })]);
    expect(of(log, "bounce").length + of(log, "rest").length).toBe(0);
    expect(path.at(-1)!.z).toBeCloseTo(STRIKE_GAP, 9);
  });

  test("a bottle thrown at the cursor breaks where its arc ends: its first contact, on the cursor on open ground", () => {
    for (const [dist, aim] of [[4, 0], [9, 0.7], [14, -2.2]] as const) {
      const sim = new Sim(FIELD, { seed: 1, rules: { infiniteAmmo: true } });
      const s = addAt(sim, 30.5, 20.5);
      arm(sim, s, BOTTLE_ITEM.id);
      // (The throw the sim makes of the command: its aim and reach on their grids — sim/command.ts.)
      const arc = throwArc(sim.map, { x: s.x, y: s.y, aim: onAim(aim), aimDist: onReach(dist) }, BOTTLE.id);
      expect(arc.struck).toBe(true);
      const c = { aimAngle: aim, aimDist: dist };
      hold(sim, s.id, cmd({ ...c, buttons: BUTTON.Fire }), 0.3);
      const thrown = of(runTicks(sim, 1, () => new Map([[s.id, cmd(c)]])), "throw")[0]!;
      const p = grenades(sim).find((g) => g.id === thrown.grenadeId)!;
      const { log } = follow(sim, p, 3, () => new Map([[s.id, cmd(c)]]));
      expect(of(log, "entityEnd")).toEqual([expect.objectContaining({ entityId: p.id, reason: "went-off" })]);
      expect(p.x).toBeCloseTo(arc.end.x, 9);
      expect(p.y).toBeCloseTo(arc.end.y, 9);
      expect(p.z).toBeCloseTo(arc.end.z, 9);
      expect(Math.hypot(p.x - (s.x + Math.cos(aim) * dist), p.y - (s.y + Math.sin(aim) * dist))).toBeLessThan(0.05);
    }
  });

  test("blasts shove a dud or a grenade, never a round in flight", () => {
    const sim = new Sim(FIELD, { seed: 1 });
    const flying = fire(sim, SLUG, 20.5, 5.5, 2, 0.5, 0, 90 * DEG);
    addGrenade(sim, "he", 21.5, 5.5, { fuse: 1, resting: true });
    addGrenade(sim, "he", 20.5, 6.5, { fuse: 0, resting: true });
    const log = runTicks(sim, 1);
    const pushed = of(log, "push").map((e) => e.targetId);
    expect(pushed).not.toContain(flying.id);
    expect(pushed).toHaveLength(1);
  });

  test("today's grenades and test projectiles alike: every test definition is registered, and resolves", () => {
    for (const d of [ROCKET, ROUND_40MM, SHELL, SLUG, SKIPPER, PROX, BOTTLE]) expect(PROJECTILES.get(d.id)).toBe(d);
  });
});
