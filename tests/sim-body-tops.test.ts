/**
 * Bodies have a top (defect A25; sim/projectiles/posts.ts `bodyPost`, motions.ts): to whatever bounces, a soldier or a
 * dummy is as tall as its stance — the actor's heights, 1.8 m standing and 1.2 m crouched (sim/stance.ts `bodyTop`) —
 * not "taller than any throw". Below its top a grenade bounces off it; above it there is nothing to meet: a throw
 * arcing over a head passes, and a drone's bomb let go over a soldier in the open is not stopped 8 m up on him (where
 * it brought the drone down). What comes down ON a body strikes it at its top — one on an impact fuze goes off there,
 * at his height — and does not come to rest on it: it bounces, then drops or rolls off to the ground.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { DRONES } from "../src/sim/content";
import { PICKUP } from "../src/sim/content/vehicles";
import { stepGrenadeBody, STRIKE_GAP, type Contact } from "../src/sim/projectiles/motion-bounce";
import { bodyPost } from "../src/sim/projectiles/posts";
import { spawnProjectile } from "../src/sim/projectiles/projectile";
import { THROW } from "../src/sim/projectiles/throw";
import type { Sim } from "../src/sim/sim";
import { bodyTop, BODY_TOP, topAt } from "../src/sim/stance";
import type { Soldier } from "../src/sim/state";
import { SOLDIER_RADIUS, TICK_DT } from "../src/sim/types";
import { droneSim, fly, flyFor, launchKit, pilotAt } from "./drone-fixtures";
import { addAt, cmd, holdSlot, of, rangeSim, runTicks, SLOT, type Logged } from "./sim-fixtures";
import { body, HE_BODY, PHYS_MAP } from "./sim-yards";
import { PICKUP_AT, pressUse, vehicle, vehicleSim } from "./vehicle-fixtures";

const QUAD = DRONES.get("quad");

/** A drone flown up and held over (x, y) in the open field, its pilot kneeling 6 m west of there. */
function hoverAt(x: number, y: number) {
  const sim = droneSim({ rules: { botsAi: false } });
  const pilot = pilotAt(sim, x - 6, y, 0);
  const e = launchKit(sim, pilot);
  flyFor(sim, pilot, fly(pilot, 0, 0), 4);
  e.x = x;
  e.y = y;
  e.vx = 0;
  e.vy = 0;
  flyFor(sim, pilot, fly(pilot, 0, 0), 0.1);
  return { sim, pilot, e };
}

/** The pilot lets one go (Fire on the first tick) and the bomb falls: 3 s of it. */
const drop = (sim: Sim, pilot: Soldier, others: (i: number) => [number, ReturnType<typeof cmd>][] = () => []): Logged[] =>
  runTicks(sim, 64 * 3, (i) => new Map([[pilot.id, fly(pilot, 0, 0, i === 0 ? BUTTON.Fire : 0)], ...others(i)]));

describe("a drone's bomb and a soldier in the open", () => {
  test("let go while it drifts over a standing soldier, it is not stopped in mid-air on him: it falls on past, and the drone flies on unhurt", () => {
    const { sim, pilot, e } = hoverAt(40.5, 20.5);
    // Right under its path, a metre and a half on: the bomb passes over his head some 9 m up.
    const enemy = addAt(sim, 42, 20.5, { team: 1 });
    e.vx = 6;
    const log = drop(sim, pilot);
    const booms = of(log, "explode");
    expect(booms).toHaveLength(1);
    // On the ground well past him, not in the air over him.
    expect(booms[0]!.z).toBeLessThan(0.1);
    expect(booms[0]!.x).toBeGreaterThan(enemy.x + 4);
    expect([e.mode, e.hp]).toEqual(["fly", QUAD.hp]);
  });

  for (const crouched of [false, true]) {
    test(`let go right over a ${crouched ? "crouching" : "standing"} soldier, it comes down on him and goes off at his height: the top of his body`, () => {
      const { sim, pilot, e } = hoverAt(40.5, 20.5);
      const enemy = addAt(sim, 40.5, 20.5, { team: 1 });
      const log = drop(sim, pilot, () => [[enemy.id, cmd({ buttons: crouched ? BUTTON.Crouch : 0 })]]);
      const [boom] = of(log, "explode");
      expect(boom).toBeDefined();
      expect([boom!.x, boom!.y]).toEqual([enemy.x, enemy.y]);
      expect(boom!.z).toBeCloseTo(topAt(crouched ? 1 : 0) + STRIKE_GAP, 9);
      // On him: he takes all but the whole blast. Ten metres up, the drone is out of its reach.
      expect(enemy.hp).toBeLessThan(20);
      expect([e.mode, e.hp]).toEqual(["fly", QUAD.hp]);
    });
  }
});

describe("a thrown grenade and a soldier in its way", () => {
  /**
   * A hard throw east from (5.5, 4.5) at a soldier 1.8 m ahead, who stands or crouches all along: where the grenade
   * meets him it is some 1.6–1.8 m up, under a standing soldier's top and well over a crouching one's.
   */
  function throwOver(crouched: boolean) {
    const sim = rangeSim({ rules: { infiniteAmmo: true, botsAi: false } });
    const thrower = addAt(sim, 5.5, 4.5);
    const other = addAt(sim, 7.3, 4.5, { team: 1, aim: Math.PI });
    const stance = cmd({ aimAngle: Math.PI, buttons: crouched ? BUTTON.Crouch : 0 });
    holdSlot(thrower, SLOT.grenades);
    thrower.drawTimer = 0;
    const aim = { aimAngle: 0, aimDist: THROW.maxRange };
    // The pin held 0.3 s (the other is down by then), then let go; two seconds on, the grenade has gone off.
    const log = runTicks(sim, 20, () => new Map([[thrower.id, cmd({ ...aim, buttons: BUTTON.Fire })], [other.id, stance]]));
    log.push(...runTicks(sim, 128, () => new Map([[thrower.id, cmd(aim)], [other.id, stance]])));
    return { other, log };
  }

  test("it bounces off a standing soldier", () => {
    const { other, log } = throwOver(false);
    expect(bodyTop(other)).toBe(BODY_TOP);
    const [first] = of(log, "bounce");
    expect(first).toMatchObject({ surface: "flesh", nz: 0 });
    expect(first!.z).toBeLessThan(BODY_TOP);
    expect(first!.x).toBeLessThan(other.x);
  });

  test("it passes over a crouching one: above his top there is nothing to meet", () => {
    const { other, log } = throwOver(true);
    expect(bodyTop(other)).toBe(topAt(1));
    expect(of(log, "bounce").filter((b) => b.surface === "flesh")).toEqual([]);
    // It flew on, well beyond him: where it went off.
    const [boom] = of(log, "explode");
    expect(boom).toBeDefined();
    expect(boom!.x).toBeGreaterThan(other.x + 5);
  });
});

describe("a soldier riding inside a hull", () => {
  test("is no body of its own to a grenade: one that comes down over the driver's seat lands on the roof's metal", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "pickup");
    const driver = addAt(sim, PICKUP_AT.x, PICKUP_AT.y - 1.8);
    pressUse(sim, driver);
    expect([driver.seat, driver.hidden]).toEqual([e.id, true]);
    const p = spawnProjectile(sim, { def: "satchel", item: "satchel", owner: -1, team: 0, x: driver.x, y: driver.y, z: 4, vx: 0, vy: 0, vz: 0 });
    const log = runTicks(sim, 64 * 2);
    expect(of(log, "bounce")[0]).toMatchObject({ grenadeId: p.id, z: PICKUP.hull.height, nz: 1, surface: "metal" });
    expect([p.resting, p.z]).toEqual([true, PICKUP.hull.height]);
  });
});

describe("what comes down on a body", () => {
  const SOLDIER = { x: 14.5, y: 12.5 } as const;
  const posts = [bodyPost(SOLDIER.x, SOLDIER.y, SOLDIER_RADIUS, BODY_TOP, "flesh")];

  /** A grenade let go `z` m up, `off` m east of the soldier's middle, moving east at `vx`: its contacts, and where it ends. */
  function dropOn(off: number, vx: number, z = 3) {
    const b = body({ x: SOLDIER.x + off, y: SOLDIER.y, z, vx });
    const contacts: Contact[] = [];
    let rested = -1;
    for (let i = 0; i < 64 * 6 && !b.resting; i++) {
      stepGrenadeBody(PHYS_MAP, b, HE_BODY, TICK_DT, contacts, posts);
      // Never lying on him: at his top's height with no speed up or down, a tick on.
      if (b.z === BODY_TOP && b.vz === 0) rested++;
    }
    return { b, contacts, rested };
  }

  test("it strikes the top of the body — flesh, at his height — and bounces", () => {
    const { contacts } = dropOn(0.1, 0);
    expect(contacts[0]).toMatchObject({ kind: "floor", z: BODY_TOP, nx: 0, ny: 0, nz: 1, surface: "flesh" });
    expect(contacts[0]!.speed).toBeGreaterThan(4);
  });

  test("it does not come to rest on him: dead on his middle it bounces, then drops to the ground at his feet", () => {
    const { b, contacts, rested } = dropOn(0, 0);
    expect(contacts.filter((c) => c.z === BODY_TOP).length).toBeGreaterThanOrEqual(1);
    expect(b.resting).toBe(true);
    expect(b.z).toBe(0);
    expect(rested).toBeLessThanOrEqual(0);
  });

  test("moving, it bounces on him and off him: it lands on the ground beside him and rests there", () => {
    // From just over his head, so the bounce leaves it some of its speed.
    const { b, contacts } = dropOn(-0.3, 2, 2);
    expect(contacts[0]).toMatchObject({ kind: "floor", z: BODY_TOP, surface: "flesh" });
    expect(b.resting).toBe(true);
    expect(b.z).toBe(0);
    expect(b.x - SOLDIER.x).toBeGreaterThan(SOLDIER_RADIUS);
    expect(contacts.filter((c) => c.kind === "wall")).toEqual([]);
  });
});
