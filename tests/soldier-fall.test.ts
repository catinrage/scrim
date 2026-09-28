/**
 * Two fixes to the fallen (soldier track):
 *  - a body goes down on its own floor, short of walls and props: along the
 *    blow when there is room, else turned along the wall, lying flat with a
 *    shorter slide or crumpled against it (rig/fall-room.ts, rig/death.ts) —
 *    before, a soldier shot with its back to a wall fell into it and vanished;
 *  - a fallen body is judged for the fog of war where it lies, not where it
 *    stood (rig/fallen.ts lyingPoint) — before, a body in plain view was
 *    hidden when the spot it stood on was behind a palm trunk.
 */
import { describe, expect, test } from "bun:test";
import { BODY, type RigPose } from "../src/client/rig/body";
import { bleedAlong, FALL_TIME, FALLEN, fallLayout, FLAT_ROOM, type FallLay } from "../src/client/rig/death";
import { FALL_ROOM, FULL_FALL_ROOM, layFall, roomAlong, type FallWorld } from "../src/client/rig/fall-room";
import { lyingPoint } from "../src/client/rig/fallen";
import { SoldierRig, type RigInput } from "../src/client/rig/rig";
import { DRAW_SCALE, toBody } from "../src/client/rig/space";
import { dist3 } from "../src/client/rig/vec";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { soldierSystem } from "../src/client/systems/soldiers";
import { POOL_ALONG } from "../src/client/systems/effects-pools";
import { DECAL_KIND } from "../src/render/decals";
import type { MapDef } from "../src/sim/map-types";
import { TICK_DT } from "../src/sim/types";
import { harness, type Harness } from "./effects-fixtures";

const SX = DRAW_SCALE.xy;
const DT = 1 / 60;

/** A 30 × 30 floor walled round, with extra solid tiles. */
function yard(solids: [number, number][] = [], obstacles: FallWorld["obstacles"] = []): FallWorld {
  const set = new Set(solids.map(([x, y]) => `${x},${y}`));
  return { heightAt: (tx, ty) => (tx <= 0 || ty <= 0 || tx >= 29 || ty >= 29 ? 3 : set.has(`${tx},${ty}`) ? 2.2 : 0), obstacles };
}

/** A wall along x = x0 (every row). */
const wallAt = (x0: number): FallWorld => yard(Array.from({ length: 30 }, (_, y) => [x0, y] as [number, number]));

/** Every joint of a pose (body space) and the limb pairs whose lengths the rig keeps. */
const JOINTS = ["pelvis", "chest", "head", "hipL", "hipR", "kneeL", "kneeR", "ankleL", "ankleR", "shoulderL", "shoulderR", "elbowL", "elbowR", "handL", "handR"] as const;
const LIMBS: readonly (readonly [(typeof JOINTS)[number], (typeof JOINTS)[number], number])[] = [
  ["hipL", "kneeL", BODY.thigh],
  ["kneeR", "ankleR", BODY.shin],
  ["shoulderL", "elbowL", BODY.upperArm],
  ["elbowR", "handR", BODY.forearm],
];

/** A soldier standing at world (x, y) aiming `aim`, killed by a blow along `angle` in `world`: its pose once still. */
function fallIn(world: FallWorld, x: number, y: number, angle: number, aim = angle + Math.PI): { pose: RigPose; lay: FallLay } {
  const bx = toBody(x);
  const by = toBody(y);
  const rig = new SoldierRig(5, bx, by, aim);
  let t = 0;
  const inp = (): RigInput => ({ x: bx, y: by, aim, aimX: bx + Math.cos(aim) * 5, aimY: by + Math.sin(aim) * 5, inHand: "carbine", grenadeHold: 0, time: t, dt: DT });
  for (let i = 0; i < 30; i++, t += DT) rig.update(inp());
  const lay = layFall(world, x, y, angle);
  rig.onDeath(t, angle, lay);
  for (let i = 0; i < Math.ceil((FALL_TIME + 0.4) / DT); i++, t += DT) rig.update(inp());
  return { pose: rig.pose, lay };
}

/** Is a disc of radius r at world (x, y) on the floor (height 0), clear of every solid tile? */
function onFloorClear(world: FallWorld, x: number, y: number, r: number): boolean {
  for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++) {
    for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++) {
      if (world.heightAt(tx, ty) === 0) continue;
      const dx = x - Math.min(Math.max(x, tx), tx + 1);
      const dy = y - Math.min(Math.max(y, ty), ty + 1);
      if (dx * dx + dy * dy < r * r) return false;
    }
  }
  return true;
}

/** The fallen pose keeps out of every solid (the head with its headgear) and off the floor, its limbs whole. */
function expectOnItsFloor(world: FallWorld, pose: RigPose, label: string): void {
  for (const k of JOINTS) {
    const p = pose[k];
    expect({ label, k, clear: onFloorClear(world, p.x * SX, p.y * SX, k === "head" ? 0.12 : 0.03) }).toEqual({ label, k, clear: true });
    expect(p.z).toBeGreaterThan(0.02);
  }
  for (const [a, b, len] of LIMBS) expect(dist3(pose[a], pose[b])).toBeCloseTo(len, 2);
}

describe("room to fall (rig/fall-room.ts)", () => {
  test("the room along a way is the floor up to the first solid or prop, less the body's half width", () => {
    const r = FALL_ROOM.radius;
    expect(roomAlong(wallAt(10), 8, 5, 1, 0, 5)).toBeCloseTo(2 - r, 1);
    expect(roomAlong(wallAt(10), 8, 5, 1, 0, 5)).toBeLessThanOrEqual(2 - r);
    expect(roomAlong(wallAt(10), 8, 5, -1, 0, 3)).toBe(3);
    // A barrel (0.35 m) 1.5 m ahead.
    const barrel = yard([], [{ x: 9.5, y: 5, r: 0.35 }]);
    expect(roomAlong(barrel, 8, 5, 1, 0, 5)).toBeCloseTo(1.5 - 0.35 - r, 1);
    // A crate (a low solid) stops it too: the body stays on its own floor.
    expect(roomAlong(yard([[9, 5]]), 8, 5.5, 1, 0, 5)).toBeCloseTo(1 - r, 1);
  });

  test("in the open a body falls along the blow, the full way", () => {
    expect(layFall(yard(), 15, 15, 0.7)).toEqual({ angle: 0.7, room: Infinity });
    expect(FULL_FALL_ROOM).toBeCloseTo(FALLEN.head * SX, 9);
  });

  test("grazing a wall it turns a little along it; square against one it crumples along the blow", () => {
    // Beside a wall (x = 10, 0.6 m away), the blow along it and 14° into it: 15° away from the wall has the full room.
    const blow = Math.PI / 2 - 0.25;
    const graze = layFall(wallAt(10), 9.4, 15, blow);
    expect(graze.room).toBe(Infinity);
    expect(graze.angle).toBeCloseTo(blow + 0.26, 9);
    // Its back to the wall (0.5 m), shot square on: no turn lets it lie flat, it slumps straight back.
    const square = layFall(wallAt(10), 9.5, 15, 0);
    expect(square.angle).toBe(0);
    expect(square.room).toBeLessThan(FLAT_ROOM);
    expect(square.back).toBeGreaterThan(1);
  });

  test("the layout never puts the head past the room, and grows smoothly with it", () => {
    expect(fallLayout()).toEqual({ slide: FALLEN.pelvis, tip: Math.PI / 2, feet: 0 });
    let last = -1;
    for (let room = 0; room <= 2; room += 0.01) {
      const l = fallLayout(room);
      const head = l.slide + Math.sin(l.tip) * (BODY.headHeight - BODY.pelvisHeight);
      expect(head).toBeLessThanOrEqual(Math.max(room, 0) + 1e-9);
      expect(l.feet).toBeGreaterThanOrEqual(0);
      expect(l.slide).toBeLessThanOrEqual(FALLEN.pelvis + 1e-9);
      if (last >= 0) expect(Math.abs(head - last)).toBeLessThan(0.08);
      last = head;
    }
    // The blood gathers under the upper body: in the open, as before (between the chest and the head).
    expect(bleedAlong() * SX).toBeCloseTo(POOL_ALONG, 9);
    expect(bleedAlong()).toBeCloseTo((FALLEN.chest + FALLEN.head) / 2, 9);
  });
});

describe("a body stays on its own floor", () => {
  test("shot with its back to a wall at any distance, square on or aslant, it never goes into it", () => {
    const world = wallAt(10);
    for (const gap of [0.32, 0.45, 0.7, 1, 1.4, 1.8]) {
      for (const angle of [0, 0.4, -0.7]) {
        const { pose, lay } = fallIn(world, 10 - gap, 15, angle);
        expectOnItsFloor(world, pose, `gap ${gap}, blow ${angle}`);
        // It still went down: lying, or slumped with its seat on the floor.
        expect(pose.pelvis.z).toBeLessThan(0.3);
        expect(pose.fallen).toBeGreaterThan(0.95);
        if (lay.room === Infinity) expect(pose.head.z).toBeLessThan(0.3);
      }
    }
  });

  test("into a corner, and across a one-tile corridor, it crumples in the space there is", () => {
    // A corner: walls along x = 10 and y = 10, the blow straight into the corner.
    const corner = yard([...Array.from({ length: 12 }, (_, i) => [10, i] as [number, number]), ...Array.from({ length: 11 }, (_, i) => [i, 10] as [number, number])]);
    const inCorner = fallIn(corner, 9.45, 9.45, Math.PI / 4);
    expectOnItsFloor(corner, inCorner.pose, "corner");
    // A corridor one tile wide (y 15..16) running east-west, the blow across it.
    const corridor = yard([...Array.from({ length: 28 }, (_, i) => [i + 1, 14] as [number, number]), ...Array.from({ length: 28 }, (_, i) => [i + 1, 16] as [number, number])]);
    const across = fallIn(corridor, 15, 15.5, Math.PI / 2);
    expectOnItsFloor(corridor, across.pose, "corridor");
  });

  test("a prop in the way is gone round too (a barrel just behind the body)", () => {
    const world = yard([], [{ x: 16, y: 15, r: 0.35 }]);
    const { pose } = fallIn(world, 15, 15, 0);
    for (const k of JOINTS) expect(Math.hypot(pose[k].x * SX - 16, pose[k].y * SX - 15)).toBeGreaterThan(0.35);
  });
});

/** The soldier system over the effects harness: soldiers drawn, sim stepped so time moves. */
function withSoldiers(map?: MapDef, fog = false): { h: Harness; sys: ReturnType<typeof soldierSystem>; run(seconds: number): void; drawn(): { x: number; y: number }[] } {
  const h = harness({ map, fog });
  const sys = soldierSystem();
  sys.attach?.(h.ctx);
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
      h.step();
      sys.update?.(h.ctx, h.frame(TICK_DT));
    }
  };
  const drawn = () =>
    new FrameBuilder(createPost())
      .build(h.ctx, h.frame(0), [sys])
      .entities.filter((e) => e.shader === "soldier")
      .map((e) => ({ x: e.params[0]!, y: e.params[1]! }));
  return { h, sys, run, drawn };
}

describe("the soldier system", () => {
  test("a soldier shot against the test yard's wall crumples short of it, its pool under it on its floor", () => {
    const { h, run } = withSoldiers();
    const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
    Object.assign(them, { x: 26.5, y: 4.5, aim: Math.PI });
    run(0.3);
    Object.assign(them, { alive: false, hp: 0, respawnTimer: 99 });
    h.emit("death", { victimId: them.id, victimKind: "soldier", killerId: h.ctx.localId, source: "carbine", x: 26.5, y: 4.5, angle: 0, headshot: false });
    run(FALL_TIME + 0.5);
    const pose = (DEBUG_EXT.soldier!.shown as (id: number) => RigPose)(them.id);
    const map = h.ctx.sim.map;
    const world: FallWorld = { heightAt: (tx, ty) => map.heightAt(tx, ty), obstacles: map.obstacles };
    expectOnItsFloor(world, pose, "test yard");
    // The pool gathers under the body it bleeds from, on its floor, short of the wall.
    const pools: { x: number; y: number; z?: number }[] = [];
    for (let t = 0; t < 6; t += 0.1) {
      run(0.1);
      pools.push(...h.build().decals.filter((d) => d.kind === DECAL_KIND.BloodPool));
    }
    expect(pools).toHaveLength(1);
    const pool = pools[0]!;
    expect(pool.z).toBe(0);
    expect(pool.x).toBeLessThan(27);
    expect(Math.hypot(pool.x - pose.pelvis.x * SX, pool.y - pose.pelvis.y * SX)).toBeLessThan(0.7);
  });

  test("a fallen enemy in plain view is drawn though the spot it stood on is behind a palm trunk; so is its corpse", () => {
    const PALMS: MapDef = {
      id: "palm-yard",
      name: "Palm Yard",
      map: ["HHHHHHHHHHHHHHH", "HA............H", "H.............H", "H......P......H", "H.............H", "H.............H", "H.............H", "H............BH", "HHHHHHHHHHHHHHH"],
      legend: {},
    };
    const { h, run, drawn } = withSoldiers(PALMS, true);
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
    Object.assign(me, { x: 7.5, y: 1.5, aim: Math.PI / 2 });
    Object.assign(them, { x: 7.5, y: 5.5, aim: -Math.PI / 2 });
    run(0.3);
    // The trunk (7.5, 3.5) hides where it stands.
    expect(h.ctx.visibility.canSeeSoldier(7.5, 5.5)).toBe(false);
    expect(drawn().some((p) => Math.hypot(p.x - 7.5, p.y - 5.5) < 0.2)).toBe(false);
    Object.assign(them, { alive: false, hp: 0, respawnTimer: 99 });
    h.emit("death", { victimId: them.id, victimKind: "soldier", killerId: me.id, source: "carbine", x: 7.5, y: 5.5, angle: 0, headshot: false });
    run(FALL_TIME + 0.5);
    // It fell east, out of the trunk's shadow: drawn, judged (and based) where it lies.
    const lying = drawn().filter((p) => Math.hypot(p.x - me.x, p.y - me.y) > 0.5);
    expect(lying).toHaveLength(1);
    expect(lying[0]!.x).toBeGreaterThan(8.2);
    expect(h.ctx.visibility.canSeeSoldier(lying[0]!.x, lying[0]!.y)).toBe(true);
    // It respawns across the yard: the body stays as a corpse, still drawn where it lies.
    Object.assign(them, { alive: true, hp: 100, x: 13.5, y: 7.5 });
    h.emit("spawn", { soldierId: them.id, team: them.team, x: 13.5, y: 7.5, angle: 0 });
    run(0.2);
    expect((DEBUG_EXT.soldier!.corpses as () => number)()).toBe(1);
    expect(drawn().some((p) => Math.hypot(p.x - lying[0]!.x, p.y - lying[0]!.y) < 0.05)).toBe(true);
  });

  test("where a fallen body lies: the first of its pelvis, chest and head the eye sees", () => {
    const { pose } = fallIn(yard(), 5, 5, 0);
    const at = { x: 0, y: 0 };
    expect(lyingPoint(pose, (x) => x > 5.5, at)).toBe(true);
    expect(at).toEqual({ x: pose.pelvis.x * SX, y: pose.pelvis.y * SX });
    expect(lyingPoint(pose, (x) => x > pose.head.x * SX - 0.01, at)).toBe(true);
    expect(at).toEqual({ x: pose.head.x * SX, y: pose.head.y * SX });
    expect(lyingPoint(pose, () => false, at)).toBe(false);
    expect(at).toEqual({ x: pose.pelvis.x * SX, y: pose.pelvis.y * SX });
  });
});
