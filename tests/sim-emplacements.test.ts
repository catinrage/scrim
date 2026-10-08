/**
 * The seat and mount framework and the M2 nest (docs/tracks/emplacements.md): E mans and E leaves; the gunner stands
 * behind the gun, a body over the sandbags (ducked, covered by them); the aim is clamped into the arc and turns at the
 * traverse speed; the M2's rounds, its belt and box change, its heat and overheat; a seat empties when its gunner
 * dies or leaves the game; all of it deterministic.
 */
import { describe, expect, test } from "bun:test";
import { ownItemUp } from "../src/client/mounts";
import { BUTTON } from "../src/sim/command";
import { EMPLACEMENTS, ITEMS } from "../src/sim/content";
import { MG_NEST } from "../src/sim/content/emplacements";
import { held, NO_ITEM } from "../src/sim/items/inventory";
import { shieldInHand, stanceOf } from "../src/sim/melee/shield-plate";
import { PROJECTILE } from "../src/sim/projectiles/projectile";
import { pivotOf } from "../src/sim/seats/mount";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { emplacement, emplacementSim, NEST, pressUse } from "./emplacement-fixtures";
import { addAt, arm, cmd, hold, type Logged, of, raise, runTicks } from "./sim-fixtures";

const DEG = Math.PI / 180;
const M2 = ITEMS.get("m2");
const HEAT = M2.heat!;

describe("manning and leaving", () => {
  test("E near the nest mans it: the gunner stands behind the gun, facing where it points; E again leaves", () => {
    const sim = emplacementSim();
    const e = emplacement(sim);
    const s = addAt(sim, NEST.x - 1, NEST.y, { aim: 0 });
    pressUse(sim, s);
    expect(s.seat).toBe(e.id);
    expect(s.seatIndex).toBe(0);
    expect(e.seats).toEqual([s.id]);
    // 0.85 m behind the pivot (0.3 m east of the centre), facing east.
    expect(s.x).toBeCloseTo(NEST.x + 0.3 - 0.85, 6);
    expect(s.y).toBeCloseTo(NEST.y, 6);
    expect(s.aim).toBeCloseTo(0, 6);
    const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]]));
    expect(of(log, "seat")).toEqual([expect.objectContaining({ soldierId: s.id, entityId: e.id, seat: 0, taken: false, reason: "left" })]);
    // Its own gun comes back up, drawn.
    expect(of(log, "switch")).toHaveLength(1);
    expect([s.seat, s.seatIndex, e.seats[0]]).toEqual([-1, -1, -1]);
    // The tick after, it walks on its own again.
    hold(sim, s.id, cmd({ moveX: -1 }), 0.3);
    expect(s.x).toBeLessThan(NEST.x + 0.3 - 0.85 - 0.3);
  });

  test("the seat event says who took which seat where", () => {
    const sim = emplacementSim();
    const e = emplacement(sim);
    const s = addAt(sim, NEST.x - 1, NEST.y);
    const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]]));
    expect(of(log, "seat")).toEqual([expect.objectContaining({ soldierId: s.id, entityId: e.id, seat: 0, taken: true, reason: "took" })]);
  });

  test("out of reach, over the sandbags, or with the seat taken, E does nothing", () => {
    const sim = emplacementSim();
    const e = emplacement(sim);
    const far = addAt(sim, NEST.x - 3, NEST.y);
    pressUse(sim, far);
    expect(far.seat).toBe(-1);
    // Just over the front sandbags (x 12): in reach of the centre, but no clear floor line to it.
    const outside = addAt(sim, 13.4, NEST.y);
    pressUse(sim, outside);
    expect(outside.seat).toBe(-1);
    const gunner = addAt(sim, NEST.x - 1, NEST.y - 0.9);
    pressUse(sim, gunner);
    expect(gunner.seat).toBe(e.id);
    const second = addAt(sim, NEST.x - 1.2, NEST.y + 0.9);
    pressUse(sim, second);
    expect(second.seat).toBe(-1);
    expect(e.seats).toEqual([gunner.id]);
  });

  test("dying or leaving the game empties the seat; the body falls where the gunner stood", () => {
    const sim = emplacementSim();
    const e = emplacement(sim);
    const s = addAt(sim, NEST.x - 1, NEST.y);
    pressUse(sim, s);
    const shooter = addAt(sim, 30.5, NEST.y, { team: 1, aim: Math.PI, primary: "carbine" });
    const log = hold(sim, shooter.id, cmd({ aimAngle: Math.PI, aimDist: 20, buttons: BUTTON.Fire }), 1.5);
    expect(s.alive).toBe(false);
    expect(of(log, "seat")).toEqual([expect.objectContaining({ soldierId: s.id, taken: false, reason: "died" })]);
    expect([s.seat, e.seats[0]]).toEqual([-1, -1]);
    const t = addAt(sim, NEST.x - 1, NEST.y);
    pressUse(sim, t);
    expect(e.seats[0]).toBe(t.id);
    sim.removeSoldier(t.id);
    expect(e.seats[0]).toBe(-1);
  });
});

describe("manning puts away what is in hand (the playtest: a grenade's arc drawn from the gun)", () => {
  /** A soldier by the nest with `item` up in hand. */
  function at(item: string) {
    const sim = emplacementSim();
    const s = addAt(sim, NEST.x - 1, NEST.y, { aim: 0 });
    const it = s.items.some((x) => x.def === item) ? raise(s, item) : arm(sim, s, item);
    s.actionTimer = 0;
    return { sim, s, it, e: emplacement(sim) };
  }
  /** E, then back out: what comes up is drawn afresh (a switch from it to itself), what was put away is gone from `putAway`. */
  function leave(sim: Sim, s: Soldier): Logged[] {
    const log = runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(s.seat).toBe(-1);
    expect(s.putAway).toBe(NO_ITEM);
    return log;
  }

  test("a grenade, pin in: out of hand while seated — Fire works the gun, never a pin or a throw —; back up as it leaves", () => {
    const { sim, s, it } = at("he");
    pressUse(sim, s);
    expect(held(s)).toBeNull();
    expect(s.putAway).toBe(it.uid);
    const log = runTicks(sim, 40, (i) => new Map([[s.id, cmd({ buttons: i < 20 ? BUTTON.Fire : 0 })]]));
    expect(of(log, "pin")).toHaveLength(0);
    expect(of(log, "throw")).toHaveLength(0);
    expect(of(log, "shot").length).toBeGreaterThan(0);
    const out = leave(sim, s);
    expect(held(s)).toBe(it);
    expect(of(out, "switch")).toEqual([expect.objectContaining({ soldierId: s.id, from: "he", to: "he" })]);
    expect(it.count).toBe(1);
  });

  test("a grenade's pin out: E mans the gun and the pin goes back in — nothing thrown, nothing live —; the trigger held through fires nothing until let go", () => {
    const { sim, s, it, e } = at("he");
    expect(of(hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 0.3), "pin")).toHaveLength(1);
    expect(s.grenadeHold).toBeGreaterThan(0);
    // E with Fire still down, then Fire held on at the gun, then let go.
    const log = [
      ...runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Fire | BUTTON.Use })]])),
      ...hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 0.5),
      ...runTicks(sim, 2),
    ];
    expect(s.seat).toBe(e.id);
    expect([s.grenadeHold, s.hand, s.putAway]).toEqual([0, NO_ITEM, it.uid]);
    expect(of(log, "throw")).toHaveLength(0);
    expect(of(log, "shot")).toHaveLength(0);
    expect(sim.world.all(PROJECTILE)).toHaveLength(0);
    // A fresh press fires the gun.
    expect(of(hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 0.3), "shot").length).toBeGreaterThan(0);
    leave(sim, s);
    expect(held(s)).toBe(it);
    expect([s.grenadeHold, it.count]).toEqual([0, 1]);
    expect(of(runTicks(sim, 64 * 3), "explode")).toHaveLength(0);
  });

  test("a scoped sniper: the scope drops as it is put away, and it comes back up unscoped", () => {
    const { sim, s, it } = at("longshot");
    runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Alt : 0 })]]));
    expect(s.scope).toBeGreaterThan(0);
    const log = runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(of(log, "scope")).toEqual([expect.objectContaining({ soldierId: s.id, level: 0 })]);
    expect([s.scope, s.hand, s.putAway]).toEqual([0, NO_ITEM, it.uid]);
    // Alt at the gun zooms nothing.
    runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Alt : 0 })]]));
    expect(s.scope).toBe(0);
    leave(sim, s);
    expect(held(s)).toBe(it);
    expect(s.scope).toBe(0);
  });

  test("the knife: put away while seated, back in hand as it leaves", () => {
    const { sim, s, it } = at("knife");
    pressUse(sim, s);
    expect([s.hand, s.putAway]).toEqual([NO_ITEM, it.uid]);
    leave(sim, s);
    expect(held(s)).toBe(it);
  });

  test("killed at the gun with a grenade put away: nothing live falls, the gun it carries flies as ever", () => {
    const { sim, s } = at("he");
    pressUse(sim, s);
    const shooter = addAt(sim, 30.5, NEST.y, { team: 1, aim: Math.PI, primary: "carbine" });
    const log = hold(sim, shooter.id, cmd({ aimAngle: Math.PI, aimDist: 20, buttons: BUTTON.Fire }), 1.5);
    expect(s.alive).toBe(false);
    expect(of(log, "drop")).toEqual([expect.objectContaining({ soldierId: s.id, weapon: "carbine" })]);
    expect([...of(log, "explode"), ...of(runTicks(sim, 64 * 2.5), "explode")]).toHaveLength(0);
  });

  test("an item raised while it sits (the sandbox's Give) is put away too, and is what comes up as it leaves", () => {
    const { sim, s } = at("knife");
    pressUse(sim, s);
    sim.give(s.id, "sidearm");
    runTicks(sim, 1);
    expect(held(s)).toBeNull();
    leave(sim, s);
    expect(held(s)?.def).toBe("sidearm");
  });

  test("a riot shield in hand is not up at the gun: the hands are on the grips, and it rides on the back", () => {
    const { sim, s } = at("knife");
    sim.give(s.id, "riot-shield");
    s.drawTimer = 0;
    const shield = s.items.find((x) => x.def === "riot-shield")!;
    expect(shieldInHand(s)).toBe(shield);
    pressUse(sim, s);
    expect(shieldInHand(s)).toBeNull();
    expect(stanceOf(s, shield).at).toBeCloseTo(Math.PI, 6);
  });

  test("the client draws no held-item UI (the throw arc, the hip ring) for a seated soldier, even an item still in hand", () => {
    const { sim, s, it } = at("he");
    expect(ownItemUp(sim, s)).toBe(it);
    pressUse(sim, s);
    // The frame between a Give raising something and the next tick putting it away.
    s.hand = it.uid;
    expect(ownItemUp(sim, s)).toBeNull();
  });
});

describe("the arc and the traverse", () => {
  test("the gun turns toward the aim at its traverse speed, and stops at the edge of its arc", () => {
    const sim = emplacementSim();
    const e = emplacement(sim);
    const s = addAt(sim, NEST.x - 1, NEST.y);
    pressUse(sim, s);
    const m = e.mounts[0]!;
    expect(m.yaw).toBeCloseTo(0, 9);
    // Aim straight down the map (south): the arc stops it at 60°, reached at 1.6 rad/s.
    const aim = { aimAngle: Math.PI / 2, aimDist: 15 };
    runTicks(sim, 10, () => new Map([[s.id, cmd(aim)]]));
    expect(m.yaw).toBeCloseTo(10 * 1.6 * TICK_DT, 9);
    hold(sim, s.id, cmd(aim), 1);
    expect(m.yaw).toBeCloseTo(60 * DEG, 9);
    // The gunner stays behind the grips as it traverses, and faces along the gun.
    const p = pivotOf(e, MG_NEST.mounts[0]!);
    expect(Math.hypot(s.x - p.x, s.y - p.y)).toBeCloseTo(0.85, 6);
    expect(s.aim).toBeCloseTo(m.yaw, 9);
    // Behind it (west): the nearer edge.
    hold(sim, s.id, cmd({ aimAngle: Math.PI - 0.1, aimDist: 15 }), 2);
    expect(m.yaw).toBeCloseTo(60 * DEG, 9);
    hold(sim, s.id, cmd({ aimAngle: -Math.PI / 2 - 0.2, aimDist: 15 }), 2);
    expect(m.yaw).toBeCloseTo(-60 * DEG, 9);
  });

  test("the gun aims at the aim point from its own pivot, not from the gunner", () => {
    const sim = emplacementSim();
    const e = emplacement(sim);
    const s = addAt(sim, NEST.x - 1, NEST.y);
    pressUse(sim, s);
    // A point 4 m east and 3 m south of where the gunner first stood, aimed at from wherever it stands each tick (as
    // the client aims: from the soldier to the cursor).
    const tx = s.x + 4;
    const ty = s.y + 3;
    runTicks(sim, 64, () => new Map([[s.id, cmd({ aimAngle: Math.atan2(ty - s.y, tx - s.x), aimDist: Math.hypot(tx - s.x, ty - s.y) })]]));
    const p = pivotOf(e, MG_NEST.mounts[0]!);
    expect(e.mounts[0]!.yaw).toBeCloseTo(Math.atan2(ty - p.y, tx - p.x), 2);
    expect(e.mounts[0]!.aimDist).toBeCloseTo(Math.hypot(tx - p.x, ty - p.y), 2);
  });
});

describe("the M2", () => {
  test("rounds leave the muzzle over the sandbags, named for the gunner and the mount, and kill in its arc", () => {
    const sim = emplacementSim();
    const e = emplacement(sim);
    const s = addAt(sim, NEST.x - 1, NEST.y);
    pressUse(sim, s);
    const target = addAt(sim, 40.5, NEST.y, { team: 1 });
    const log = hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 30, buttons: BUTTON.Fire }), 1);
    const shots = of(log, "shot");
    // 550 a minute: 9 or 10 in a second.
    expect(shots.length).toBeGreaterThanOrEqual(9);
    expect(shots.length).toBeLessThanOrEqual(10);
    expect(shots[0]).toMatchObject({ soldierId: s.id, weapon: "m2", mountId: e.id });
    // From the muzzle: 1.4 m out from the pivot at 1.12 m, over the bags (x 12–13).
    expect(shots[0]!.x).toBeCloseTo(NEST.x + 0.3 + 1.4, 4);
    expect(shots[0]!.z).toBeCloseTo(1.12, 9);
    expect(target.alive).toBe(false);
    expect(of(log, "death")[0]).toMatchObject({ victimId: target.id, killerId: s.id, source: "m2" });
    // A body round takes 85 (armour off), a centre one kills outright.
    expect(of(log, "hit").every((h) => h.damage >= 60)).toBe(true);
  });

  test("a target outside its arc is out of its reach: the gun stops at the edge and misses it", () => {
    const sim = emplacementSim();
    const s = addAt(sim, NEST.x - 1, NEST.y);
    pressUse(sim, s);
    // Due south of the pivot, 12 m: 90° off the facing.
    const target = addAt(sim, NEST.x + 0.3, NEST.y + 12, { team: 1 });
    hold(sim, s.id, cmd({ aimAngle: Math.atan2(target.y - s.y, target.x - s.x), aimDist: 12, buttons: BUTTON.Fire }), 2);
    expect(target.alive).toBe(true);
  });

  test("ducked behind the bags (Crouch), the gunner fires nothing; up again, it does", () => {
    const sim = emplacementSim();
    const s = addAt(sim, NEST.x - 1, NEST.y);
    pressUse(sim, s);
    const down = hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 20, buttons: BUTTON.Fire | BUTTON.Crouch }), 0.5);
    expect(of(down, "shot").length).toBeLessThanOrEqual(1);
    expect(s.crouch).toBe(1);
    const up = hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 20, buttons: BUTTON.Fire }), 0.5);
    expect(of(up, "shot").length).toBeGreaterThan(2);
  });

  test("a 150-round belt, then a long box change", () => {
    const sim = emplacementSim();
    const e = emplacement(sim);
    const s = addAt(sim, NEST.x - 1, NEST.y);
    pressUse(sim, s);
    const m = e.mounts[0]!;
    expect(m.item.mag).toBe(150);
    m.item.mag = 3;
    const log = hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 20, buttons: BUTTON.Fire }), 0.6);
    expect(of(log, "shot")).toHaveLength(3);
    // Pulled dry, it clicks and starts the box change: 7 s, stage by stage, each named for the mount.
    expect(of(log, "reload")[0]).toMatchObject({ soldierId: s.id, weapon: "m2", stage: "start", mountId: e.id });
    const change = hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 20 }), 7);
    expect(of(change, "reload").map((r) => r.stage)).toEqual(["magOut", "magIn", "bolt", "done"]);
    expect(m.item.mag).toBe(150);
    expect(m.item.reserve).toBe(300 - 150);
  });
});

describe("heat", () => {
  test("continuous fire overheats it after ~70 rounds; it fires nothing until it has cooled to its limit, then frees", () => {
    const sim = emplacementSim({ rules: { infiniteAmmo: true } });
    const e = emplacement(sim);
    const s = addAt(sim, NEST.x - 1, NEST.y);
    pressUse(sim, s);
    const m = e.mounts[0]!;
    const fire = cmd({ aimAngle: 0, aimDist: 20, buttons: BUTTON.Fire });
    const log = hold(sim, s.id, fire, 9);
    const locked = of(log, "overheat").find((o) => o.locked);
    expect(locked).toMatchObject({ soldierId: s.id, item: "m2", mountId: e.id });
    const before = of(log, "shot").filter((x) => x.at <= locked!.at);
    expect(before.length).toBe(70);
    // While it is hot nothing fires, the trigger held down all along.
    const after = of(log, "shot").filter((x) => x.at > locked!.at);
    expect(after).toHaveLength(0);
    expect(m.item.locked).toBe(true);
    // Let go: it cools at its rate to its limit (not before), then frees.
    const cooling = hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 20 }), 5);
    const freed = of(cooling, "overheat").find((o) => !o.locked);
    expect(freed).toBeDefined();
    const cool = (1 - HEAT.unlockAt) / HEAT.coolPerSecond;
    // The heat at the lock was ≤ 1; it waited at least its cool time since the trigger let go, less the ticks it already cooled.
    expect(freed!.at - locked!.at).toBeGreaterThan((cool - 9 + (locked!.at - log[0]!.at) * TICK_DT) / TICK_DT - 2);
    expect(m.item.locked).toBe(false);
  });

  test("bursts keep it cool: five rounds, a pause, again — it never locks", () => {
    const sim = emplacementSim({ rules: { infiniteAmmo: true } });
    const e = emplacement(sim);
    const s = addAt(sim, NEST.x - 1, NEST.y);
    pressUse(sim, s);
    const log = runTicks(sim, 64 * 20, (i) => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 20, buttons: i % 90 < 35 ? BUTTON.Fire : 0 })]]));
    expect(of(log, "overheat")).toHaveLength(0);
    expect(of(log, "shot").length).toBeGreaterThan(60);
    expect(e.mounts[0]!.item.heat).toBeLessThan(0.6);
  });

  test("a hot gun cools when nobody mans it", () => {
    const sim = emplacementSim({ rules: { infiniteAmmo: true } });
    const e = emplacement(sim);
    const s = addAt(sim, NEST.x - 1, NEST.y);
    pressUse(sim, s);
    hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 20, buttons: BUTTON.Fire }), 3);
    const hot = e.mounts[0]!.item.heat;
    expect(hot).toBeGreaterThan(0.3);
    pressUse(sim, s);
    runTicks(sim, 64);
    // Once its last cycle has run out, at its rate: nearly a second's worth.
    const cooled = hot - e.mounts[0]!.item.heat;
    expect(cooled).toBeGreaterThan(HEAT.coolPerSecond * 0.85);
    expect(cooled).toBeLessThanOrEqual(HEAT.coolPerSecond * (1 + 2 / 64) + 1e-9);
  });
});

describe("the gunner is a body behind the bags", () => {
  test("standing, it is exposed over the sandbags; ducked, a round from the front comes down into them", () => {
    const sim = emplacementSim();
    const s = addAt(sim, NEST.x - 1, NEST.y);
    pressUse(sim, s);
    const shooter = addAt(sim, 25.5, NEST.y + 0.2, { team: 1, aim: Math.PI, primary: "carbine" });
    shooter.crouch = 0;
    // Ducked: the round aimed chest to chest comes down to its lowered chest and meets the bags at x 12.
    const ducked = runTicks(sim, 64, (i) =>
      new Map([
        [s.id, cmd({ aimAngle: 0, aimDist: 15, buttons: BUTTON.Crouch })],
        [shooter.id, cmd({ aimAngle: Math.atan2(s.y - shooter.y, s.x - shooter.x), aimDist: 15, buttons: i > 20 && i % 8 === 0 ? BUTTON.Fire : 0 })],
      ]),
    );
    expect(of(ducked, "shot").length).toBeGreaterThan(0);
    expect(of(ducked, "hit").filter((h) => h.targetId === s.id)).toHaveLength(0);
    // Up: hit.
    const up = runTicks(sim, 64, (i) =>
      new Map([
        [s.id, cmd({ aimAngle: 0, aimDist: 15 })],
        [shooter.id, cmd({ aimAngle: Math.atan2(s.y - shooter.y, s.x - shooter.x), aimDist: 15, buttons: i > 20 && i % 8 === 0 ? BUTTON.Fire : 0 })],
      ]),
    );
    expect(of(up, "hit").filter((h) => h.targetId === s.id).length).toBeGreaterThan(0);
  });

  test("soldiers walk round the gun on its tripod", () => {
    const sim = emplacementSim();
    const e = emplacement(sim);
    const p = pivotOf(e, MG_NEST.mounts[0]!);
    const s = addAt(sim, p.x, p.y - 1.2);
    hold(sim, s.id, cmd({ moveY: 1 }), 1);
    // It came by the gun, not through it.
    const d = Math.hypot(s.x - p.x, s.y - p.y);
    expect(d > MG_NEST.footprint.r + s.radius - 0.02 || s.y > p.y + 0.5).toBe(true);
  });
});

describe("determinism", () => {
  test("the same commands give the same state, manning, firing, overheating and leaving", () => {
    const run = (): number => {
      const sim = emplacementSim({ rules: { infiniteAmmo: true } });
      const s = addAt(sim, NEST.x - 1, NEST.y);
      const t = addAt(sim, 35.5, 9.5, { team: 1 });
      runTicks(sim, 64 * 12, (i) =>
        new Map([
          [s.id, cmd({ aimAngle: Math.sin(i / 50) * 0.8, aimDist: 25, buttons: (i === 3 || i === 700 ? BUTTON.Use : 0) | (i > 10 && i % 200 < 150 ? BUTTON.Fire : 0) })],
          [t.id, cmd({ moveY: Math.sin(i / 30), aimAngle: Math.PI })],
        ]),
      );
      return sim.stateHash();
    };
    expect(run()).toBe(run());
  });

  test("the definitions are registered: the nest stands for the map's `mg`, its gun is mounted only", () => {
    expect(EMPLACEMENTS.get("mg-nest").placement).toBe("mg");
    expect(M2.tags).toContain("mounted");
    expect(M2.droppable).toBe(false);
  });
});
