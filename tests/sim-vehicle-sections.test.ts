/**
 * A car's low front and rear (the owner's ask: sim/vehicles/types.ts `HullDef.sections`, sim/world/steps.ts): the
 * pickup's bonnet and bed count as low — about a low wall —, its cab full height; the Humvee is full height all along.
 * The one line rule then holds for each stretch: a standing soldier's round crosses the bonnet or the bed to a
 * standing soldier behind it; a crouched one behind it is covered (the round coming down to his chest meets it); the
 * cab stops both, and so does every part of a Humvee. What flies, a grenade bouncing and a blast meet each stretch to
 * its own top. Walking into a pickup: the whole box.
 *
 * The yard (tests/vehicle-fixtures.ts): the pickup at (12.5, 10.5) facing east — its bed x 9.85–11.55, its cab
 * 11.55–13.65, its bonnet 13.65–15.15, y 9.5–11.5 —, the Humvee at (12.5, 20.5), y 19.35–21.65.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { PICKUP } from "../src/sim/content/vehicles";
import { hullPosts } from "../src/sim/projectiles/hull-posts";
import type { Sim } from "../src/sim/sim";
import { chestAt, eyeAt, topAt } from "../src/sim/stance";
import type { Soldier } from "../src/sim/state";
import { AIM_HEIGHT } from "../src/sim/types";
import { segmentEnters, type BodyHit } from "../src/sim/world/bodies";
import { roomAt } from "../src/sim/world/blockers";
import { kindOf } from "../src/sim/world/kinds";
import { stepsOf, topAlong } from "../src/sim/world/steps";
import { addAt, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { HUMVEE_AT, PICKUP_AT, vehicle, vehicleSim } from "./vehicle-fixtures";

/** Down the bonnet's middle, the bed's, the cab's (x), across the hull (y: north of it to south of it). */
const BONNET_X = 14.4;
const BED_X = 10.7;
const CAB_X = 12.6;
const NORTH = 4.5;
/** Just behind the hull's south side (y 11.5), clear of it. */
const BEHIND = 12.1;
const LOW = PICKUP.hull.sections![0]!.height;

const stance = (crouched: boolean): number => (crouched ? BUTTON.Crouch : 0);

interface Duel {
  sim: Sim;
  s: Soldier;
  t: Soldier;
}

/** A shooter (team 0) at (x, sy) and a target (team 1) at (x, ty), each settled in its stance. */
function duel(x: number, sy: number, sCrouched: boolean, ty: number, tCrouched: boolean): Duel {
  const sim = vehicleSim({ rules: { infiniteAmmo: true, botsAi: false } });
  const aim = Math.atan2(ty - sy, 0);
  const s = addAt(sim, x, sy, { aim });
  const t = addAt(sim, x, ty, { team: 1, aim: aim + Math.PI });
  runTicks(sim, 16, () => new Map([[s.id, cmd({ aimAngle: aim, buttons: stance(sCrouched) })], [t.id, cmd({ aimAngle: aim + Math.PI, buttons: stance(tCrouched) })]]));
  return { sim, s, t };
}

/** One trigger pull by the duel's shooter, both keeping their stances. */
function shoot({ sim, s, t }: Duel): Logged[] {
  const aim = Math.atan2(t.y - s.y, t.x - s.x);
  const sc = s.crouch > 0.5;
  const tc = t.crouch > 0.5;
  return runTicks(sim, 2, (i) => new Map([[s.id, cmd({ aimAngle: aim, buttons: stance(sc) | (i === 0 ? BUTTON.Fire : 0) })], [t.id, cmd({ aimAngle: aim + Math.PI, buttons: stance(tc) })]]));
}

describe("the pickup's sections, as data", () => {
  test("its bonnet and bed are low, its cab full height; the Humvee has no sections", () => {
    const steps = stepsOf(PICKUP.hull.length, PICKUP.hull.height, PICKUP.hull.sections)!;
    expect(steps.map((s) => [s.u0, s.u1, s.z1])).toEqual([
      [-2.65, expect.closeTo(-0.95, 9), LOW],
      [expect.closeTo(-0.95, 9), expect.closeTo(1.15, 9), 1.8],
      [expect.closeTo(1.15, 9), 2.65, LOW],
    ]);
    expect(LOW).toBeLessThan(AIM_HEIGHT);
    // Crouch cover: a whole crouched body — its chest, its eyes, its top — is under the bonnet and the bed.
    for (const h of [chestAt(1), eyeAt(1), topAt(1)]) expect(LOW).toBeGreaterThan(h);
    const sim = vehicleSim();
    const pickup = vehicle(sim, "pickup");
    expect(kindOf(pickup).body!(pickup)!.steps).toEqual(steps);
    const humvee = vehicle(sim, "humvee");
    expect(kindOf(humvee).body!(humvee)!.steps).toBeUndefined();
    // What a section leaves of the hull at its tail is the hull's height; a wreck sags, its sections too.
    expect(stepsOf(4, 2, [{ length: 1, height: 1 }])).toEqual([
      { u0: -2, u1: 1, z1: 2 },
      { u0: 1, u1: 2, z1: 1 },
    ]);
    expect(stepsOf(4, 2, [{ length: 1, height: 1 }], 0.5)).toEqual([
      { u0: -2, u1: 1, z1: 1 },
      { u0: 1, u1: 2, z1: 0.5 },
    ]);
  });
});

describe("a round across a car", () => {
  test("a standing soldier's round crosses the bonnet to a standing soldier behind it", () => {
    const d = duel(BONNET_X, NORTH, false, BEHIND, false);
    const log = shoot(d);
    expect(of(log, "hit")).toEqual([expect.objectContaining({ targetId: d.t.id, z: AIM_HEIGHT })]);
    expect(of(log, "vehicleHit")).toEqual([]);
  });

  test("and across the bed", () => {
    const d = duel(BED_X, NORTH, false, BEHIND, false);
    expect(of(shoot(d), "hit")).toEqual([expect.objectContaining({ targetId: d.t.id })]);
  });

  test("crouched behind the bonnet, he is covered: the round coming down to his chest strikes the bonnet", () => {
    const d = duel(BONNET_X, NORTH, false, BEHIND, true);
    expect(d.t.crouch).toBe(1);
    const log = shoot(d);
    expect(of(log, "hit")).toEqual([]);
    const struck = of(log, "vehicleHit");
    expect(struck).toEqual([expect.objectContaining({ entityId: vehicle(d.sim, "pickup").id })]);
    expect(struck[0]!.z).toBeLessThan(LOW);
    expect(struck[0]!.z).toBeGreaterThan(chestAt(1));
    expect(d.t.hp).toBe(100);
  });

  test("crouched behind the bed, the same", () => {
    const d = duel(BED_X, NORTH, false, BEHIND, true);
    const log = shoot(d);
    expect(of(log, "hit")).toEqual([]);
    expect(of(log, "vehicleHit")).toHaveLength(1);
  });

  test("crouched behind the bonnet, his own round rises into it: he stands up to shoot over it", () => {
    const crouched = duel(BONNET_X, BEHIND, true, NORTH, false);
    const log = shoot(crouched);
    expect(of(log, "hit")).toEqual([]);
    expect(of(log, "vehicleHit")).toHaveLength(1);
    const standing = duel(BONNET_X, BEHIND, false, NORTH, false);
    expect(of(shoot(standing), "hit")).toEqual([expect.objectContaining({ targetId: standing.t.id })]);
  });

  test("the cab stops a standing soldier's round, and a crouched one's", () => {
    for (const crouched of [false, true]) {
      const d = duel(CAB_X, NORTH, false, BEHIND, crouched);
      const log = shoot(d);
      expect(of(log, "hit")).toEqual([]);
      expect(of(log, "vehicleHit")).toEqual([expect.objectContaining({ entityId: vehicle(d.sim, "pickup").id })]);
    }
  });

  test("a full-height hull (the Humvee) stops a round everywhere along it, standing or crouched", () => {
    for (const x of [HUMVEE_AT.x - 2.1, HUMVEE_AT.x, HUMVEE_AT.x + 2.1]) {
      for (const crouched of [false, true]) {
        const d = duel(x, 15, false, 22.3, crouched);
        const log = shoot(d);
        expect(of(log, "hit")).toEqual([]);
        expect(of(log, "vehicleHit")).toEqual([expect.objectContaining({ entityId: vehicle(d.sim, "humvee").id })]);
      }
    }
  });

  test("aimed at the pickup's bonnet with nobody behind it, a standing round flies over it; a crouched one's strikes it", () => {
    for (const crouched of [false, true]) {
      // (The target far off the line: the shooter aims south, down the bonnet, at the hull alone.)
      const d = duel(BONNET_X, NORTH, crouched, 40, false);
      d.t.x = 60;
      const log = runTicks(d.sim, 2, (i) => new Map([[d.s.id, cmd({ aimAngle: Math.PI / 2, buttons: stance(crouched) | (i === 0 ? BUTTON.Fire : 0) })]]));
      // (Flying over the pickup, it strikes the Humvee parked south of it.)
      expect(of(log, "vehicleHit").map((h) => h.entityId)).toEqual([vehicle(d.sim, crouched ? "pickup" : "humvee").id]);
    }
  });
});

describe("what flies, bounces and blows up meets each stretch to its own top", () => {
  const hit: BodyHit = { id: -1, f: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };

  test("a segment at a standing chest crosses the bonnet and enters the cab; lower, it enters the bonnet's side", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "pickup");
    const shape = kindOf(e).body!(e)!;
    // Across the bonnet at 1.2 m: over it. At 0.8 m: into its north side.
    expect(segmentEnters(shape, e.x, e.y, e.angle, BONNET_X, NORTH, AIM_HEIGHT, BONNET_X, BEHIND, AIM_HEIGHT, 0, hit)).toBe(false);
    expect(segmentEnters(shape, e.x, e.y, e.angle, BONNET_X, NORTH, 0.8, BONNET_X, BEHIND, 0.8, 0, hit)).toBe(true);
    expect(hit.y).toBeCloseTo(PICKUP_AT.y - 1, 9);
    expect(hit.ny).toBeCloseTo(-1, 9);
    // Along it from ahead at 1.2 m: over the bonnet, into the windscreen's foot (the cab's front, x 13.65).
    expect(segmentEnters(shape, e.x, e.y, e.angle, 20, PICKUP_AT.y, AIM_HEIGHT, 5, PICKUP_AT.y, AIM_HEIGHT, 0, hit)).toBe(true);
    expect(hit.x).toBeCloseTo(PICKUP_AT.x + 1.15, 9);
    expect(hit.nx).toBeCloseTo(1, 9);
    // Coming down onto the bed: through its top.
    expect(segmentEnters(shape, e.x, e.y, e.angle, BED_X, PICKUP_AT.y, 3, BED_X, PICKUP_AT.y, 0, 0, hit)).toBe(true);
    expect(hit.z).toBeCloseTo(LOW, 9);
    expect(hit.nz).toBe(1);
    // Starting inside it (under the bed's top): not struck.
    expect(segmentEnters(shape, e.x, e.y, e.angle, BED_X, PICKUP_AT.y, 0.5, CAB_X, PICKUP_AT.y, 0.5, 0, hit)).toBe(false);
  });

  test("a grenade bounces off posts as tall as the hull is where each stands; a blast on it is as tall as it is there", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "pickup");
    const shape = kindOf(e).body!(e)!;
    const posts = hullPosts(e)!;
    expect(posts.map((p) => p.top)).toEqual(posts.map((p) => topAlong(shape, p.x - e.x)));
    expect(posts[0]!.top).toBe(LOW);
    expect(posts[posts.length - 1]!.top).toBe(LOW);
    expect(Math.max(...posts.map((p) => p.top))).toBe(1.8);
  });

  test("walking into it is the whole box: no room on the bonnet or in the bed", () => {
    const sim = vehicleSim();
    expect(roomAt(sim as never, BONNET_X, PICKUP_AT.y)).toBe(false);
    expect(roomAt(sim as never, BED_X, PICKUP_AT.y)).toBe(false);
    expect(roomAt(sim as never, BONNET_X, BEHIND)).toBe(true);
  });
});
