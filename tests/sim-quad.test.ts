/**
 * The quad's seats and its riders (sim/content/vehicles.ts QUAD; sim/seats/hands-seat.ts): the rider drives and
 * cannot shoot; the pillion fights with its own weapon — any way round, on the move, reloading, switching with the
 * number keys, throwing — less what the seat bars; both are out in the open, rounds find them; its low hull covers a
 * crouched soldier, not a standing one; shot to a fire it burns down, goes up and leaves its wreck; a hard crash
 * throws its riders about.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { QUAD } from "../src/sim/content/vehicles";
import { applyDamage } from "../src/sim/damage/damage";
import { NO_ITEM } from "../src/sim/items/inventory";
import { VEHICLE_STATE } from "../src/sim/vehicles/types";
import { addAt, arm, cmd, of, runTicks } from "./sim-fixtures";
import { PILLION, QUAD_AT, quadScene, RIDER } from "./quad-fixtures";
import { drive, wrecks } from "./vehicle-fixtures";

const FIRE = BUTTON.Fire;

/** `s` aims at (x, y) from where it is (its command, with `buttons`). */
const aimAt = (s: { x: number; y: number }, x: number, y: number, buttons = 0, more = {}) => cmd({ aimAngle: Math.atan2(y - s.y, x - s.x), aimDist: Math.hypot(x - s.x, y - s.y), buttons, ...more });

describe("the quad's seats", () => {
  test("the rider drives and cannot shoot: its hands hold nothing, Fire fires nothing", () => {
    const { sim, rider } = quadScene();
    const log = runTicks(sim, 40, () => new Map([[rider.id, cmd({ aimAngle: 1, buttons: FIRE })]]));
    expect(rider.hand).toBe(NO_ITEM);
    expect(of(log, "shot").filter((e) => e.soldierId === rider.id)).toEqual([]);
    expect(rider.seatIndex).toBe(RIDER);
  });

  for (const [name, angle] of [
    ["ahead, past its own rider", 0],
    ["abeam to the left", -Math.PI / 2],
    ["behind", Math.PI],
    ["abeam to the right, behind", Math.PI * 0.7],
  ] as const) {
    test(`the pillion fires its own gun ${name} and hits what it aims at`, () => {
      const { sim, pillion } = quadScene();
      const ex = pillion.x + Math.cos(angle) * 8;
      const ey = pillion.y + Math.sin(angle) * 8;
      const enemy = addAt(sim, ex, ey, { team: 1, aim: angle + Math.PI });
      const log = runTicks(sim, 30, (i) => new Map([[pillion.id, aimAt(pillion, ex, ey, i > 12 ? FIRE : 0)]]));
      expect(Math.abs(Math.atan2(Math.sin(pillion.aim - angle), Math.cos(pillion.aim - angle)))).toBeLessThan(0.05);
      expect(of(log, "shot").filter((e) => e.soldierId === pillion.id && e.mountId === undefined).length).toBeGreaterThan(0);
      expect(of(log, "hit").filter((e) => e.attackerId === pillion.id && e.targetId === enemy.id).length).toBeGreaterThan(0);
      expect(pillion.seatIndex).toBe(PILLION);
    });
  }

  test("on the move it faces where it aims, and its rounds still land", () => {
    const { sim, q, rider, pillion } = quadScene();
    const enemy = addAt(sim, QUAD_AT.x + 9, QUAD_AT.y - 9, { team: 1 });
    const log = runTicks(sim, 90, (i) => new Map([[rider.id, drive(0.5)], [pillion.id, aimAt(pillion, enemy.x, enemy.y, i > 40 && i % 6 < 3 ? FIRE : 0)]]));
    expect(Math.hypot(q.vx, q.vy)).toBeGreaterThan(3);
    const toEnemy = Math.atan2(enemy.y - pillion.y, enemy.x - pillion.x);
    expect(Math.abs(Math.atan2(Math.sin(pillion.aim - toEnemy), Math.cos(pillion.aim - toEnemy)))).toBeLessThan(0.08);
    expect(of(log, "hit").filter((e) => e.attackerId === pillion.id && e.targetId === enemy.id).length).toBeGreaterThan(0);
  });

  test("the pillion reloads, switches with the number keys (not seats) and throws a grenade from the saddle", () => {
    const { sim, pillion } = quadScene({ rules: { infiniteAmmo: false } });
    const gun = pillion.items.find((i) => i.def === "carbine")!;
    gun.mag = 0;
    let log = runTicks(sim, 4 * 64, (i) => new Map([[pillion.id, cmd({ aimAngle: 1, buttons: i === 0 ? BUTTON.Reload : 0 })]]));
    expect(of(log, "reload").some((e) => e.soldierId === pillion.id && e.stage === "done")).toBe(true);
    expect(gun.mag).toBe(30);
    // Key 2: its sidearm, not the rider's seat.
    log = runTicks(sim, 2, (i) => new Map([[pillion.id, cmd({ aimAngle: 1, slot: i === 0 ? 1 : -1 })]]));
    expect(of(log, "switch").some((e) => e.soldierId === pillion.id && e.to === "sidearm")).toBe(true);
    expect(pillion.seatIndex).toBe(PILLION);
    // Key 4: a grenade, its pin pulled and thrown.
    runTicks(sim, 40, (i) => new Map([[pillion.id, cmd({ aimAngle: 1, aimDist: 10, slot: i === 0 ? 3 : -1 })]]));
    log = runTicks(sim, 40, (i) => new Map([[pillion.id, cmd({ aimAngle: 1, aimDist: 10, buttons: i < 20 ? FIRE : 0 })]]));
    expect(of(log, "throw").filter((e) => e.soldierId === pillion.id).length).toBe(1);
    expect(pillion.seatIndex).toBe(PILLION);
  });

  test("what the seat bars does nothing: no mine is laid off the saddle", () => {
    const { sim, pillion } = quadScene();
    arm(sim, pillion, "ap-mine");
    runTicks(sim, 40, () => new Map([[pillion.id, cmd({ aimAngle: 1 })]]));
    const log = runTicks(sim, 80, (i) => new Map([[pillion.id, cmd({ aimAngle: 1, buttons: i % 2 === 0 ? FIRE : 0 })]]));
    expect(of(log, "deploy")).toEqual([]);
    expect(QUAD.seats[PILLION]!.barred).toContain("deploy");
  });

  test("the rider's number key 2 moves it to the empty pillion seat, its gun drawn afresh", () => {
    const { sim, rider, pillion } = quadScene();
    runTicks(sim, 2, (i) => new Map([[pillion.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(pillion.seat).toBe(-1);
    const log = runTicks(sim, 2, (i) => new Map([[rider.id, cmd({ slot: i === 0 ? PILLION : -1 })]]));
    expect(rider.seatIndex).toBe(PILLION);
    expect(rider.hand).not.toBe(NO_ITEM);
    expect(of(log, "switch").some((e) => e.soldierId === rider.id)).toBe(true);
  });
});

describe("the pillion's rounds judged as its player saw the others", () => {
  /** A runner crossing the pillion's line 8 m abeam, eastward; `past` ticks beyond it the pillion fires, `rewind` ticks back. */
  function crossing(past: number, rewind?: number) {
    const { sim, pillion } = quadScene({ rules: { infiniteAmmo: true } });
    const line = { x: pillion.x, y: pillion.y + 8 };
    const runner = addAt(sim, line.x - 2.5, line.y, { team: 1 });
    const look = cmd({ aimAngle: Math.PI / 2, aimDist: 8, ...(rewind !== undefined ? { rewind } : {}) });
    const run = cmd({ moveX: 1 });
    const log = runTicks(sim, 60, () => new Map([[pillion.id, look], [runner.id, cmd()]]));
    let guard = 0;
    while (runner.x < line.x && ++guard < 200) log.push(...runTicks(sim, 1, () => new Map([[pillion.id, look], [runner.id, run]])));
    log.push(...runTicks(sim, past - 1, () => new Map([[pillion.id, look], [runner.id, run]])));
    log.push(...runTicks(sim, 1, () => new Map([[pillion.id, { ...look, buttons: FIRE }], [runner.id, run]])));
    return { log, runner, pillion };
  }

  test("a runner gone out of its line ten ticks ago: without a rewind the round passes behind; with one it is hit, as a soldier's would", () => {
    const missed = crossing(10);
    expect(of(missed.log, "shot").filter((e) => e.soldierId === missed.pillion.id)).toHaveLength(1);
    expect(of(missed.log, "hit").filter((e) => e.targetId === missed.runner.id)).toHaveLength(0);
    const struck = crossing(10, 10);
    expect(of(struck.log, "hit").filter((e) => e.targetId === struck.runner.id && e.attackerId === struck.pillion.id)).toHaveLength(1);
  });
});

describe("the quad's riders out in the open", () => {
  test("an enemy's rounds strike the rider and the pillion, not only the hull", () => {
    for (const who of ["rider", "pillion"] as const) {
      const scene = quadScene();
      const target = scene[who];
      const enemy = addAt(scene.sim, QUAD_AT.x, QUAD_AT.y - 9, { team: 1, aim: Math.PI / 2 });
      // (Single shots, the burst's climb settled between them.)
      const log = runTicks(scene.sim, 64, (i) => new Map([[enemy.id, aimAt(enemy, target.x, target.y, i % 16 === 8 ? FIRE : 0)]]));
      expect(of(log, "hit").filter((e) => e.attackerId === enemy.id && e.targetId === target.id).length).toBeGreaterThan(0);
    }
  });

  test("its low hull covers a soldier crouched behind it from a standing shooter; standing, he is hit over it", () => {
    for (const crouched of [true, false]) {
      const { sim, q } = quadScene();
      // Nobody aboard: the hull alone.
      runTicks(sim, 2, (i) => new Map(sim.state.soldiers.map((s) => [s.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })])));
      expect(q.seats).toEqual([-1, -1]);
      const hid = addAt(sim, QUAD_AT.x, QUAD_AT.y + 1.0, { team: 1, aim: -Math.PI / 2 });
      const shooter = addAt(sim, QUAD_AT.x, QUAD_AT.y - 7, { aim: Math.PI / 2 });
      const stance = crouched ? BUTTON.Crouch : 0;
      runTicks(sim, 16, () => new Map([[hid.id, cmd({ aimAngle: -Math.PI / 2, buttons: stance })], [shooter.id, aimAt(shooter, hid.x, hid.y)]]));
      const log = runTicks(sim, 24, (i) => new Map([[hid.id, cmd({ aimAngle: -Math.PI / 2, buttons: stance })], [shooter.id, aimAt(shooter, hid.x, hid.y, i % 4 === 0 ? FIRE : 0)]]));
      const onHim = of(log, "hit").filter((e) => e.targetId === hid.id).length;
      if (crouched) {
        expect(onHim).toBe(0);
        expect(of(log, "vehicleHit").filter((e) => e.entityId === q.id).length).toBeGreaterThan(0);
      } else expect(onHim).toBeGreaterThan(0);
    }
  });

  test("set on fire it burns down and goes up — its riders, still aboard, with it — and leaves a quad's wreck", () => {
    const { sim, q, rider, pillion } = quadScene();
    applyDamage(sim, q.id, { attackerId: -1, source: "world", damage: QUAD.hp * 0.8, angle: 0, x: q.x, y: q.y, z: 0.5, type: "crush", penetration: 1, byId: -1, fromAbove: false });
    expect(q.state).toBe(VEHICLE_STATE.Burning);
    const log = runTicks(sim, 64 * 10, () => new Map([[rider.id, cmd({})], [pillion.id, cmd({})]]));
    expect(of(log, "vehicleWrecked").map((e) => e.def)).toEqual(["quad"]);
    expect(wrecks(sim).map((w) => w.def)).toEqual(["quad"]);
    const deaths = of(log, "death").filter((e) => e.source === "quad");
    expect(deaths.map((e) => e.victimId).sort()).toEqual([rider.id, pillion.id].sort());
    for (const s of [rider, pillion]) expect(s.seat).toBe(-1);
  });

  test("a hard crash throws its riders about (nothing round them)", () => {
    const { sim, q, rider, pillion } = quadScene();
    // East at full throttle into the sandbags at x 80.
    const log = runTicks(sim, 64 * 5, () => new Map([[rider.id, drive(1)]]));
    const crash = of(log, "vehicleCrash").filter((e) => e.entityId === q.id);
    expect(Math.max(...crash.map((e) => e.speed))).toBeGreaterThan(QUAD.occupants.crash + 2);
    for (const s of [rider, pillion]) expect(of(log, "hit").some((e) => e.targetId === s.id && e.damageType === "crush")).toBe(true);
  });
});
