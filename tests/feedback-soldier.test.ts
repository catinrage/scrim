/**
 * The feedback round on the soldier track (client): bodies an HE blast shoves
 * (they slide, lift, spin and rock, settle, never through a wall; the pose
 * keeps its shape), wired into the soldier system.
 */
import { describe, expect, test } from "bun:test";
import { corpseMotion, CORPSE, displaced, movedPose, shoveCorpse, stepCorpse, type CorpseWorld } from "../src/client/rig/corpse-push";
import { FALL_TIME } from "../src/client/rig/death";
import { SoldierRig, type RigInput } from "../src/client/rig/rig";
import { clonePose, type RigPose } from "../src/client/rig/body";
import { DRAW_SCALE } from "../src/client/rig/space";
import { dist3 } from "../src/client/rig/vec";
import { soldierSystem } from "../src/client/systems/soldiers";
import { blastPush, PUSH, pushVelocity } from "../src/sim/projectiles/blast-push";
import type { EntityDraw } from "../src/render/frame";
import { harness } from "./effects-fixtures";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";

const DT = 1 / 60;
const OPEN: CorpseWorld = { isBlocked: () => false, obstacles: [] };
/** Solid for x >= 10. */
const WALL: CorpseWorld = { isBlocked: (tx) => tx >= 10, obstacles: [] };

/** A body lying where it fell at (5, 5), fallen along +x. */
function fallen(): RigPose {
  const rig = new SoldierRig(3, 5, 5, Math.PI);
  let t = 0;
  const inp = (): RigInput => ({ x: 5, y: 5, aim: Math.PI, aimX: 0, aimY: 5, inHand: "carbine", grenadeHold: 0, time: t, dt: DT });
  for (let i = 0; i < 30; i++, t += DT) rig.update(inp());
  rig.onDeath(t, 0);
  for (let i = 0; i < Math.ceil((FALL_TIME + 0.3) / DT); i++, t += DT) rig.update(inp());
  return rig.pose;
}

const LIMBS: readonly (readonly [keyof RigPose, keyof RigPose])[] = [
  ["hipL", "kneeL"],
  ["kneeL", "ankleL"],
  ["shoulderR", "elbowR"],
  ["elbowR", "handR"],
  ["pelvis", "chest"],
  ["chest", "head"],
];

describe("a body shoved by a blast", () => {
  test("slides away from the blast with a little lift, spins, rocks and settles flat", () => {
    const m = corpseMotion();
    const p = blastPush({ inBounds: () => true, heightAt: () => 0 }, 4, 5, 0, 5, 5, 0)!;
    const v = pushVelocity(p, PUSH.corpse);
    shoveCorpse(m, v.vx, v.vy, v.vz, 0.3);
    let peak = 0;
    let rocked = 0;
    for (let i = 0; i < 180; i++) {
      stepCorpse(m, DT, OPEN, 5, 5);
      peak = Math.max(peak, m.z);
      rocked = Math.max(rocked, Math.abs(m.roll));
      expect(m.z).toBeGreaterThanOrEqual(0);
    }
    expect(m.x).toBeGreaterThan(0.6);
    expect(m.x).toBeLessThan(3);
    expect(Math.abs(m.y)).toBeLessThan(1e-9);
    expect(peak).toBeGreaterThan(0.03);
    expect(rocked).toBeGreaterThan(0.1);
    expect(Math.abs(m.yaw)).toBeGreaterThan(0.3);
    expect(m.moving).toBe(false);
    expect(m.roll).toBe(0);
  });

  test("a wall stops it: the body's circle never enters the solid", () => {
    const m = corpseMotion();
    shoveCorpse(m, 6, 1, 1, 0.7);
    for (let i = 0; i < 240; i++) {
      stepCorpse(m, DT, WALL, 9, 5);
      expect(9 + m.x).toBeLessThanOrEqual(10 - CORPSE.radius + 1e-6);
    }
    expect(m.moving).toBe(false);
    // It slid along the wall.
    expect(m.y).toBeGreaterThan(0.05);
  });

  test("the pose goes with it and keeps its shape; nothing sinks through the floor", () => {
    const pose = fallen();
    const m = corpseMotion();
    expect(movedPose(pose, m)).toBe(pose);
    shoveCorpse(m, 3, 0, 1, 0.2);
    for (let i = 0; i < 12; i++) {
      stepCorpse(m, DT, OPEN, pose.pelvis.x * DRAW_SCALE.xy, pose.pelvis.y * DRAW_SCALE.xy);
      const moved = movedPose(pose, m);
      for (const [a, b] of LIMBS) expect(dist3(moved[a] as never, moved[b] as never)).toBeCloseTo(dist3(pose[a] as never, pose[b] as never), 6);
      for (const k of ["head", "handL", "handR", "ankleL", "ankleR", "elbowL", "elbowR"] as const) expect(moved[k].z).toBeGreaterThanOrEqual(0.05 - 1e-9);
    }
    for (let i = 0; i < 240; i++) stepCorpse(m, DT, OPEN, pose.pelvis.x * DRAW_SCALE.xy, pose.pelvis.y * DRAW_SCALE.xy);
    expect(displaced(m)).toBe(true);
    const rest = movedPose(pose, m);
    // Pelvis moved by the offset (body space), turned by the yaw; lying flat again.
    expect(rest.pelvis.x).toBeCloseTo(pose.pelvis.x + m.x / DRAW_SCALE.xy, 6);
    expect(rest.pelvis.z).toBeCloseTo(pose.pelvis.z, 6);
    expect(rest.hipYaw).toBeCloseTo(pose.hipYaw + m.yaw, 9);
  });
});

describe("the soldier system", () => {
  /** The drawn soldier bodies this frame. */
  function bodies(h: ReturnType<typeof harness>, sys: ReturnType<typeof soldierSystem>): EntityDraw[] {
    const view = new FrameBuilder(createPost()).build(h.ctx, h.frame(0), [sys]);
    return view.entities.filter((e) => e.shader === "soldier");
  }

  test("a blast shoves a fallen soldier's body away; the living stand firm", () => {
    const h = harness();
    const sys = soldierSystem();
    sys.attach?.(h.ctx);
    const sim = h.ctx.sim;
    const me = sim.soldier(h.ctx.localId)!;
    const them = sim.state.soldiers.find((s) => s.id !== me.id)!;
    them.x = me.x + 4;
    them.y = me.y;
    for (let i = 0; i < 10; i++) sys.update?.(h.ctx, h.frame());
    them.alive = false;
    h.emit("death", { victimId: them.id, victimKind: "soldier", killerId: me.id, source: "carbine", x: them.x, y: them.y, angle: 0, headshot: false });
    for (let i = 0; i < 60; i++) sys.update?.(h.ctx, h.frame());
    const before = bodies(h, sys).map((e) => ({ x: e.params[0]!, y: e.params[1]! }));
    h.emit("explode", { grenadeId: 1, ownerId: me.id, x: them.x - 0.5, y: them.y, z: 0, radius: 4.5 });
    for (let i = 0; i < 150; i++) sys.update?.(h.ctx, h.frame());
    const after = bodies(h, sys).map((e) => ({ x: e.params[0]!, y: e.params[1]! }));
    expect(after).toHaveLength(2);
    // The living (the local player) did not move; the body went east, away from the blast.
    const mine = (list: { x: number; y: number }[]) => list.find((p) => Math.hypot(p.x - me.x, p.y - me.y) < 0.2);
    expect(mine(before)).toBeDefined();
    expect(mine(after)).toEqual(mine(before)!);
    const body = (list: { x: number; y: number }[]) => list.find((p) => Math.hypot(p.x - me.x, p.y - me.y) >= 0.2)!;
    expect(body(after).x - body(before).x).toBeGreaterThan(0.5);
  });
});

describe("a flashed soldier's pose", () => {
  /** Stand at (5, 5) aiming east with a carbine, blind `blind` from a flash toward `toFlash`, for `seconds`. */
  function stand(rig: SoldierRig, t0: number, seconds: number, blind: number, toFlash: number | null = 0): { pose: RigPose; t: number } {
    let t = t0;
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      t += DT;
      rig.update({ x: 5, y: 5, aim: 0, aimX: 11, aimY: 5, inHand: "carbine", grenadeHold: 0, time: t, dt: DT, blind, toFlash });
    }
    // A living rig's pose is live (rewritten every frame): keep a copy.
    return { pose: clonePose(rig.pose), t };
  }
  const headGap = (p: RigPose) => dist3(p.handL, p.head);

  test("unflashed, the pose is the rig's own", () => {
    const a = new SoldierRig(5, 5, 5, 0);
    const b = new SoldierRig(5, 5, 5, 0);
    for (let i = 1; i <= 30; i++) {
      a.update({ x: 5, y: 5, aim: 0, aimX: 11, aimY: 5, inHand: "carbine", grenadeHold: 0, time: i * DT, dt: DT });
      b.update({ x: 5, y: 5, aim: 0, aimX: 11, aimY: 5, inHand: "carbine", grenadeHold: 0, time: i * DT, dt: DT, blind: 0, toFlash: 0 });
    }
    expect(b.pose).toEqual(a.pose);
  });

  test("blinded by a flash ahead: forearm over the eyes, head turned away, gun sagging; it recovers", () => {
    const rig = new SoldierRig(6, 5, 5, 0);
    const ready = stand(rig, 0, 0.5, 0);
    const calm = ready.pose;
    expect(headGap(calm)).toBeGreaterThan(0.4);
    // A fifth of a second after the pop the arm is up.
    const flashed = stand(rig, ready.t, 0.2, 0.95, 0);
    const p = flashed.pose;
    expect(headGap(p)).toBeLessThan(0.2);
    expect(p.handL.z).toBeGreaterThan(p.shoulderL.z);
    expect(Math.abs(p.headYaw - calm.headYaw)).toBeGreaterThan(0.6);
    expect(p.weapon.pitch).toBeLessThan(calm.weapon.pitch - 0.3);
    for (const [a, b] of [["shoulderL", "elbowL"], ["elbowL", "handL"], ["shoulderR", "elbowR"], ["elbowR", "handR"]] as const) {
      expect(dist3(p[a], p[b])).toBeCloseTo(0.3, 3);
    }
    // The gun stays in the firing hand.
    expect(dist3(p.handR, p.weapon.origin)).toBeCloseTo(dist3(calm.handR, calm.weapon.origin), 3);
    // Whiteout over: the hand comes back down to the gun.
    const after = stand(rig, flashed.t, 2.5, 0).pose;
    expect(headGap(after)).toBeCloseTo(headGap(calm), 1);
    expect(after.headYaw).toBeCloseTo(calm.headYaw, 2);
  });

  test("the pose scales with how blind: a side-on flash raises the arm part way", () => {
    const gap = (blind: number) => headGap(stand(new SoldierRig(7, 5, 5, 0), 0, 1, blind, Math.PI / 2).pose);
    const none = gap(0);
    const some = gap(0.24);
    const full = gap(0.9);
    expect(some).toBeLessThan(none - 0.05);
    expect(some).toBeGreaterThan(full + 0.05);
  });

  test("the head turns away from the flash, whichever side it is on", () => {
    const yaw = (toFlash: number) => stand(new SoldierRig(8, 5, 5, 0), 0, 0.6, 0.9, toFlash).pose.headYaw;
    expect(yaw(0.4)).toBeLessThan(-0.3);
    expect(yaw(-0.4)).toBeGreaterThan(0.3);
  });
});
