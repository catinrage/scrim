/**
 * The crouch round, the lines (sim/shot-line.ts, sim/stance.ts): rounds go
 * chest to chest under the one line rule; sight stays eye to eye.
 *
 * On the lanes (tests/sim-yards.ts) a low wall (0.95 m) stands at x 10–11 on
 * row 6 and row 7 is open sand: a crouched soldier just behind the wall
 * (x 11.5) is covered from a standing enemy at x 2.5 — whose round comes down
 * into the wall —, neither sees him nor is seen (crouch cover), and must stand
 * up to see and shoot back over it. Out in the open nothing covers a crouched body. Between
 * standing soldiers every line is level, exactly as before (the golden master
 * holds that to the bit; here, 400 random shots agree with `traceRay`).
 */
import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { DUST_YARD } from "../src/maps/dust-yard";
import { FLASHBANG_POP } from "../src/sim/content/projectiles";
import { popFlash } from "../src/sim/projectiles/flash";
import { BUTTON } from "../src/sim/command";
import { GameMap } from "../src/sim/game-map";
import { type ProjectileEntity } from "../src/sim/projectiles/projectile";
import { THROW, throwArc } from "../src/sim/projectiles/throw";
import { traceRay, type Target } from "../src/sim/hitscan";
import { soldiersSee } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { chestOf, traceShot } from "../src/sim/shot-line";
import { Sim } from "../src/sim/sim";
import { ITEMS } from "../src/sim/content";
import { baseSpread, spreadCone } from "../src/sim/items/spread";
import type { HitscanAction } from "../src/sim/items/types";
import { chestAt, CROUCH, eyeHeight, throwHeight } from "../src/sim/stance";
import type { Soldier } from "../src/sim/state";
import { AIM_HEIGHT, TICK_DT } from "../src/sim/types";
import { WEAPONS } from "./weapons-view";
import { addAt, arm, cmd, holdSlot, type Logged, of, runTicks } from "./sim-fixtures";
import { FUSE, LANE, LANES, LANES_MAP } from "./sim-yards";
import { blindness } from "../src/sim/damage/status";

const WALL_ROW = LANE.lowWall + 0.5;
const OPEN_ROW = LANE.lowWall + 1.5;
/** The wall's top as the map stores it (0.95 m in float32). */
const LOW = LANES_MAP.heightAt(10, LANE.lowWall);

const lanes = (): Sim => new Sim(LANES, { seed: 11, rules: { infiniteAmmo: true, botsAi: false } });
const stance = (crouched: boolean): number => (crouched ? BUTTON.Crouch : 0);

interface Duel {
  sim: Sim;
  s: Soldier;
  t: Soldier;
}

/** A shooter (team 0) at (sx, y) and a target (team 1) at (tx, y), each settled in its stance. */
function duel(sx: number, sCrouched: boolean, tx: number, tCrouched: boolean, y = WALL_ROW): Duel {
  const sim = lanes();
  const s = addAt(sim, sx, y, { aim: tx > sx ? 0 : Math.PI });
  const t = addAt(sim, tx, y, { team: 1, aim: tx > sx ? Math.PI : 0 });
  const aimAngle = Math.atan2(0, tx - sx);
  runTicks(sim, 16, () => new Map([[s.id, cmd({ aimAngle, buttons: stance(sCrouched) })], [t.id, cmd({ aimAngle: aimAngle + Math.PI, buttons: stance(tCrouched) })]]));
  return { sim, s, t };
}

/** One trigger pull by the duel's shooter, both keeping their stances. */
function shoot({ sim, s, t }: Duel): Logged[] {
  const aimAngle = Math.atan2(t.y - s.y, t.x - s.x);
  const sc = s.crouch > 0.5;
  const tc = t.crouch > 0.5;
  return runTicks(sim, 2, (i) => new Map([[s.id, cmd({ aimAngle, buttons: stance(sc) | (i === 0 ? BUTTON.Fire : 0) })], [t.id, cmd({ aimAngle: aimAngle + Math.PI, buttons: stance(tc) })]]));
}

describe("chest to chest: the low-wall duel", () => {
  test("a crouched soldier just behind a low wall is covered: a standing enemy's round comes down into the wall", () => {
    const d = duel(2.5, false, 11.5, true);
    expect(d.t.crouch).toBe(1);
    const log = shoot(d);
    expect(of(log, "hit")).toEqual([]);
    const bullet = of(log, "bullet")[0]!;
    expect(bullet.end).toBe("wall");
    const imp = of(log, "impact")[0]!;
    // Into the wall's near face (x 10), below its top, on the way down from the chest.
    expect(imp.x).toBeCloseTo(10, 6);
    expect(imp.z).toBeLessThan(LOW);
    expect(imp.z).toBeLessThan(AIM_HEIGHT);
    expect(imp.z).toBeGreaterThan(chestAt(1));
    expect(bullet.z1).toBe(imp.z);
    expect(d.t.hp).toBe(100);
  });

  test("standing there, the same soldier is hit over the wall (as before the crouch round)", () => {
    const d = duel(2.5, false, 11.5, false);
    const log = shoot(d);
    expect(of(log, "hit")).toEqual([expect.objectContaining({ targetId: d.t.id, z: AIM_HEIGHT })]);
    expect(of(log, "bullet")[0]!.z1).toBe(AIM_HEIGHT);
  });

  test("crouched right behind it, he neither sees nor is seen (eye to eye, mutual: crouch cover); standing, he sees and is seen over it", () => {
    const d = duel(2.5, false, 11.5, true);
    const { s, t, sim } = d;
    expect(soldiersSee(sim.map, [], s.x, s.y, t.x, t.y, eyeHeight(s), eyeHeight(t))).toBe(false);
    expect(soldiersSee(sim.map, [], t.x, t.y, s.x, s.y, eyeHeight(t), eyeHeight(s))).toBe(false);
    // Two crouched soldiers see nothing of each other across it (0.75 m eyes under a 0.95 m wall).
    expect(soldiersSee(sim.map, [], s.x, s.y, t.x, t.y, eyeHeight({ crouch: 1 }), eyeHeight({ crouch: 1 }))).toBe(false);
    const up = duel(2.5, false, 11.5, false);
    expect(soldiersSee(up.sim.map, [], up.s.x, up.s.y, up.t.x, up.t.y, eyeHeight(up.s), eyeHeight(up.t))).toBe(true);
  });

  test("crouched, his own round rises into the wall: he must stand up to shoot over it", () => {
    const crouched = duel(11.5, true, 2.5, false);
    const log = shoot(crouched);
    expect(of(log, "hit")).toEqual([]);
    const imp = of(log, "impact")[0]!;
    expect(imp.x).toBeCloseTo(11, 6);
    expect(imp.nx).toBe(1);
    expect(imp.z).toBeLessThan(LOW);
    expect(of(log, "shot")[0]!.z).toBeCloseTo(chestAt(1), 12);
    const standing = duel(11.5, false, 2.5, false);
    expect(of(shoot(standing), "hit")).toEqual([expect.objectContaining({ targetId: standing.t.id })]);
  });

  test("two crouched soldiers across a low wall shoot level into it; in the open they hit each other", () => {
    expect(of(shoot(duel(2.5, true, 11.5, true)), "hit")).toEqual([]);
    const open = duel(2.5, true, 11.5, true, OPEN_ROW);
    const log = shoot(open);
    expect(of(log, "hit")).toEqual([expect.objectContaining({ targetId: open.t.id })]);
    expect(of(log, "hit")[0]!.z).toBeCloseTo(chestAt(1), 12);
  });

  test("far enough behind the wall a crouched soldier is exposed again, as the geometry says", () => {
    // From 2.5, the line to a crouched chest (0.65 m) clears the wall's far top edge (x 11) once the body is about
    // 11 m behind it.
    const near = duel(2.5, false, 13.5, true);
    expect(of(shoot(near), "hit")).toEqual([]);
    const far = duel(2.5, false, 24.5, true);
    expect(of(shoot(far), "hit")).toEqual([expect.objectContaining({ targetId: far.t.id })]);
  });

  test("on open ground a crouched body is hit like a standing one, at its chest; and it hits back", () => {
    const d = duel(2.5, false, 11.5, true, OPEN_ROW);
    const log = shoot(d);
    const hit = of(log, "hit")[0]!;
    expect(hit).toMatchObject({ targetId: d.t.id, targetKind: "soldier" });
    expect(hit.z).toBeCloseTo(chestAt(1), 12);
    const back = duel(11.5, true, 2.5, false, OPEN_ROW);
    expect(of(shoot(back), "hit")[0]).toMatchObject({ targetId: back.t.id, z: AIM_HEIGHT });
  });

  test("every pellet of a Scattergun at a crouched soldier behind a crate ends on the crate", () => {
    const sim = lanes();
    const s = addAt(sim, 7.5, LANE.crate + 0.5);
    arm(sim, s, "scattergun");
    const t = addAt(sim, 11.5, LANE.crate + 0.5, { team: 1, aim: Math.PI });
    runTicks(sim, 16, () => new Map([[t.id, cmd({ buttons: BUTTON.Crouch })]]));
    const log = runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Fire : 0 })], [t.id, cmd({ buttons: BUTTON.Crouch })]]));
    expect(of(log, "hit")).toEqual([]);
    const onCrate = of(log, "impact").filter((e) => e.x >= 9.99 && e.x <= 11.01);
    expect(onCrate.length).toBeGreaterThan(0);
    for (const e of onCrate) expect(e.surface).toBe("wood");
    expect(t.hp).toBe(100);
  });

  test("crouched right behind a crate, the muzzle is pulled in (the crate is in front of it); standing it is not", () => {
    for (const crouched of [true, false]) {
      const sim = lanes();
      const s = addAt(sim, 9.62, LANE.crate + 0.5);
      runTicks(sim, 16, () => new Map([[s.id, cmd({ buttons: stance(crouched) })]]));
      const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: stance(crouched) | BUTTON.Fire })]]));
      const shot = of(log, "shot")[0]!;
      if (crouched) expect(shot.x).toBeLessThan(10);
      else expect(shot.x).toBeCloseTo(9.62 + 0.55, 4);
    }
  });
});

describe("chest to chest: the line itself", () => {
  test("between standing bodies it is traceRay to the bit (400 random shots over Dust Yard)", () => {
    const map = new GameMap(parseMap(DUST_YARD));
    const rng = new Rng(4);
    for (let i = 0; i < 400; i++) {
      const targets: Target[] = Array.from({ length: 4 }, (_, k) => ({ kind: "soldier", id: k, x: rng.range(2, 62), y: rng.range(2, 46), r: 0.3, crouch: 0 }));
      const [x, y, a] = [rng.range(2, 62), rng.range(2, 46), rng.range(-Math.PI, Math.PI)];
      const shot = traceShot(map, targets, x, y, AIM_HEIGHT, a, 60);
      const ray = traceRay(map, targets, x, y, a, 60, AIM_HEIGHT);
      expect({ end: shot.end, t: shot.t, x: shot.x, y: shot.y, target: shot.target, wall: shot.wall }).toEqual(ray);
      expect(shot.rise).toBe(0);
      expect(shot.z).toBe(AIM_HEIGHT);
    }
  });

  test("it aims at the first body along the aim; a body behind it changes nothing", () => {
    const t1: Target = { kind: "soldier", id: 1, x: 8, y: 1.5, r: 0.3, crouch: 1 };
    const t2: Target = { kind: "soldier", id: 2, x: 12, y: 1.5, r: 0.3, crouch: 0 };
    const map = { heightAt: () => 0 };
    const a = traceShot(map, [t1, t2], 1, 1.5, AIM_HEIGHT, 0, 60);
    const b = traceShot(map, [t2, t1], 1, 1.5, AIM_HEIGHT, 0, 60);
    expect(a.target).toBe(t1);
    expect(b.target).toBe(t1);
    expect(a.z).toBe(chestOf(t1));
    expect(a.rise).toBeCloseTo((chestAt(1) - AIM_HEIGHT) / (8 - 0.3 - 1), 12);
  });
});

describe("crouched: steadier", () => {
  test("the cone's base and bloom shrink to CROUCH.spread; walking pace carries no moving penalty either way", () => {
    const sim = lanes();
    const s = addAt(sim, 5.5, OPEN_ROW);
    const standing = spreadCone(s);
    s.spread = 0.05;
    const bloomed = spreadCone(s);
    s.crouch = 1;
    expect(spreadCone(s)).toBeCloseTo(bloomed * CROUCH.spread, 12);
    s.spread = 0;
    expect(spreadCone(s)).toBeCloseTo(standing * CROUCH.spread, 12);
    s.vx = WEAPONS.carbine.runSpeed * CROUCH.speed;
    expect(spreadCone(s)).toBeCloseTo(standing * CROUCH.spread, 12);
  });

  test("a crouched, still, scoped Longshot is perfect on every shot; unscoped it is tighter than standing", () => {
    const sim = lanes();
    const s = addAt(sim, 5.5, OPEN_ROW);
    arm(sim, s, "longshot");
    runTicks(sim, 16, () => new Map([[s.id, cmd({ buttons: BUTTON.Crouch })]]));
    // Its hip spread at the pointer's distance, steadied by the crouch.
    const hip = baseSpread((ITEMS.get("longshot").fire as HitscanAction).spread, false, s.aimDist);
    expect(spreadCone(s)).toBeCloseTo(hip * CROUCH.spread, 12);
    runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Crouch | BUTTON.Alt })]]));
    expect(s.scope).toBe(1);
    const log = runTicks(sim, 64 * 8, (i) => new Map([[s.id, cmd({ buttons: BUTTON.Crouch | (i % 2 === 1 ? BUTTON.Fire : 0) })]]));
    const shots = of(log, "shot");
    expect(shots.length).toBeGreaterThanOrEqual(5);
    for (const e of shots) {
      expect(e.spread).toBe(0);
      expect(e.angle).toBe(0);
    }
  });
});

describe("crouched: the knife", () => {
  test("a standing knifer reaches a crouched body in the open, and strikes it low", () => {
    const sim = lanes();
    const s = addAt(sim, 5.5, OPEN_ROW);
    arm(sim, s, "carbine");
    holdSlot(s, 2);
    const t = addAt(sim, 6.4, OPEN_ROW, { team: 1, aim: Math.PI });
    runTicks(sim, 16, () => new Map([[t.id, cmd({ buttons: BUTTON.Crouch })]]));
    const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Fire })], [t.id, cmd({ buttons: BUTTON.Crouch })]]));
    const hit = of(log, "hit")[0]!;
    expect(hit).toMatchObject({ targetId: t.id, source: "knife" });
    expect(hit.z).toBeCloseTo(1.1 - CROUCH.chestDrop, 12);
  });

  test("crouched facing a crate, the blade strikes the crate (standing, it swings over it)", () => {
    for (const crouched of [true, false]) {
      const sim = lanes();
      const s = addAt(sim, 9.4, LANE.crate + 0.5);
      holdSlot(s, 2);
      runTicks(sim, 16, () => new Map([[s.id, cmd({ buttons: stance(crouched) })]]));
      const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: stance(crouched) | BUTTON.Fire })]]));
      const imp = of(log, "impact");
      if (crouched) expect(imp).toEqual([expect.objectContaining({ surface: "wood", z: 1.1 - CROUCH.chestDrop })]);
      else expect(imp).toEqual([]);
    }
  });
});

describe("crouched: grenades", () => {
  test("a crouched throw leaves the hand lower, and throwArc with that hand is the throw tick for tick", () => {
    const sim = lanes();
    const s = addAt(sim, 5.5, OPEN_ROW);
    holdSlot(s, 3);
    runTicks(sim, 40, () => new Map([[s.id, cmd({ buttons: BUTTON.Crouch, aimDist: 9 })]]));
    const hand = throwHeight(s, THROW.height);
    expect(hand).toBeCloseTo(THROW.height - CROUCH.chestDrop, 12);
    const arc = throwArc(sim.map, { x: s.x, y: s.y, aim: 0, aimDist: 9, z: hand }, "he");
    const log = runTicks(sim, 30, (i) => new Map([[s.id, cmd({ buttons: BUTTON.Crouch | (i < 20 ? BUTTON.Fire : 0), aimDist: 9 })]]));
    const thrown = of(log, "throw")[0]!;
    expect(thrown.z).toBeCloseTo(hand, 12);
    const g = sim.world.get(thrown.grenadeId) as ProjectileEntity;
    // Tick for tick: the grenade flies the predicted arc (the launch, then a point per tick, the throw's own included).
    const since = sim.state.tick - thrown.at;
    const p = arc.points[since + 1]!;
    expect(g.x).toBeCloseTo(p.x, 9);
    expect(g.y).toBeCloseTo(p.y, 9);
    expect(g.z).toBeCloseTo(p.z, 9);
    // Standing, the hand is THROW.height exactly.
    expect(throwHeight({ crouch: 0 }, THROW.height)).toBe(THROW.height);
    expect(FUSE.he).toBeGreaterThan(since * TICK_DT);
  });

  test("a flash on the floor beyond a low wall blinds a standing soldier behind it, not a crouched one", () => {
    for (const crouched of [false, true]) {
      const sim = lanes();
      const s = addAt(sim, 11.5, WALL_ROW, { aim: Math.PI });
      runTicks(sim, 16, () => new Map([[s.id, cmd({ aimAngle: Math.PI, buttons: stance(crouched) })]]));
      const g = { id: 999, kind: "projectile", def: "flash", item: "flash", x: 7.5, y: WALL_ROW, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: 1, dead: false } as unknown as ProjectileEntity;
      popFlash(sim, g, FLASHBANG_POP);
      expect(blindness(s) > 0).toBe(!crouched);
    }
  });
});
