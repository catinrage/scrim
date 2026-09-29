import { describe, expect, test } from "bun:test";
import { angleDiff } from "../src/core/math";
import { SoldierRig, type RigInput } from "../src/client/rig/rig";
import { BODY, clonePose, MAG_STATE, type RigPose } from "../src/client/rig/body";
import { ejectAnchor, magAnchor, muzzleAnchor } from "../src/client/rig/anchors";
import { WEAPON_GEOMETRY, weaponPoint } from "../src/client/rig/holds";
import { actionLayer, createActions } from "../src/client/rig/actions";
import { FALL_TIME, FALLEN } from "../src/client/rig/death";
import { dist3 } from "../src/client/rig/vec";
import { toBody, worldPoint } from "../src/client/rig/space";
import { createSoldier } from "../src/sim/state";
import { WEAPONS } from "./weapons-view";
import type { WeaponId } from "../src/sim/types";

const DT = 1 / 60;

/** Drive a rig: move at (vx, vy) while aiming at `aim`, for `seconds`. */
function drive(rig: SoldierRig, from: { x: number; y: number; t: number }, vx: number, vy: number, aim: number, seconds: number, inHand: WeaponId = "carbine") {
  let { x, y, t } = from;
  const poses: RigPose[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    x += vx * DT;
    y += vy * DT;
    t += DT;
    const inp: RigInput = { x, y, aim, aimX: x + Math.cos(aim) * 6, aimY: y + Math.sin(aim) * 6, inHand, grenadeHold: 0, time: t, dt: DT };
    // A living rig's pose is live (rewritten every frame): keep copies.
    poses.push(clonePose(rig.update(inp)));
  }
  return { x, y, t, poses };
}

/** Every number in the pose is finite. */
function finite(v: unknown): boolean {
  if (typeof v === "number") return Number.isFinite(v);
  if (v && typeof v === "object") return Object.values(v).every(finite);
  return true;
}

describe("the soldier rig", () => {
  test("limbs keep their lengths through a run, a strafe, a backpedal and a turn", () => {
    const rig = new SoldierRig(3, 10, 10, 0);
    let at = { x: 10, y: 10, t: 0 };
    const all: RigPose[] = [];
    for (const [vx, vy, aim] of [
      [4.7, 0, 0],
      [0, 4.7, 0],
      [-2.35, 0, 0],
      [0, 0, 2.5],
    ] as const) {
      const r = drive(rig, at, vx, vy, aim, 1.2);
      at = r;
      all.push(...r.poses);
    }
    for (const p of all) {
      expect(finite(p)).toBe(true);
      expect(dist3(p.hipL, p.kneeL)).toBeCloseTo(BODY.thigh, 5);
      expect(dist3(p.kneeL, p.ankleL)).toBeCloseTo(BODY.shin, 5);
      expect(dist3(p.hipR, p.kneeR)).toBeCloseTo(BODY.thigh, 5);
      expect(dist3(p.shoulderL, p.elbowL)).toBeCloseTo(BODY.upperArm, 5);
      expect(dist3(p.elbowR, p.handR)).toBeCloseTo(BODY.forearm, 5);
      // The spine never twists past its limit.
      expect(Math.abs(angleDiff(Math.atan2(p.chestForward.y, p.chestForward.x), p.hipYaw))).toBeLessThan(1.2);
      // Boots on or above the floor, knees above the boots.
      expect(p.ankleL.z).toBeGreaterThanOrEqual(BODY.ankleHeight - 1e-9);
      expect(p.kneeL.z).toBeGreaterThan(p.ankleL.z);
    }
  });

  test("standing ready, the hands are on the rifle's grip and foregrip", () => {
    const rig = new SoldierRig(1, 5, 5, 0.4);
    const { poses } = drive(rig, { x: 5, y: 5, t: 0 }, 0, 0, 0.4, 1);
    const p = poses.at(-1)!;
    const w = p.weapon;
    expect(w.id).toBe("carbine");
    expect(dist3(p.handR, w.origin)).toBeLessThan(0.01);
    const fore = weaponPoint(w.origin, w.yaw, w.pitch, WEAPON_GEOMETRY.carbine.support!);
    expect(dist3(p.handL, fore)).toBeLessThan(0.02);
    // The barrel points along the aim, butt at the right shoulder.
    expect(Math.abs(angleDiff(0.4, w.yaw))).toBeLessThan(0.1);
    const butt = weaponPoint(w.origin, w.yaw, w.pitch, { x: WEAPON_GEOMETRY.carbine.butt, y: 0, z: 0 });
    expect(dist3(butt, p.shoulderR)).toBeLessThan(0.16);
  });

  test("the same inputs give the same poses", () => {
    const run = () => {
      const rig = new SoldierRig(7, 2, 3, 1);
      let at = drive(rig, { x: 2, y: 3, t: 0 }, 3, -1, 1, 0.7);
      rig.onShot(at.t, "carbine");
      rig.onHit(2, 34);
      at = drive(rig, at, -1, 2, -2, 0.7);
      rig.onReload(at.t, "carbine", "start");
      return JSON.stringify(drive(rig, at, 0, 0, -2, 0.5).poses);
    };
    expect(run()).toBe(run());
  });

  test("a shot kicks the gun back along the aim and springs home", () => {
    const rig = new SoldierRig(2, 5, 5, 0);
    let at = drive(rig, { x: 5, y: 5, t: 0 }, 0, 0, 0, 0.8);
    const rest = { ...rig.pose.weapon.origin };
    rig.onShot(at.t, "carbine");
    at = drive(rig, at, 0, 0, 0, 0.04);
    expect(rig.pose.weapon.origin.x).toBeLessThan(rest.x - 0.01);
    drive(rig, at, 0, 0, 0, 0.6);
    expect(Math.abs(rig.pose.weapon.origin.x - rest.x)).toBeLessThan(0.003);
  });

  test("death: the body falls along the killing blow and lies on the floor", () => {
    const rig = new SoldierRig(4, 5, 5, Math.PI);
    const at = drive(rig, { x: 5, y: 5, t: 0 }, 0, 0, Math.PI, 0.5);
    rig.onDeath(at.t, 0);
    const end = drive(rig, at, 0, 0, Math.PI, FALL_TIME + 0.3).poses.at(-1)!;
    expect(end.fallen).toBeCloseTo(1, 5);
    expect(end.head.z).toBeLessThan(0.25);
    expect(end.head.x).toBeGreaterThan(5.9);
    expect(Math.abs(end.head.y - 5)).toBeLessThan(0.2);
    expect(end.weapon.id).toBeNull();
    // Shot from the front, it lands on its back.
    expect(end.chestForward.z).toBeGreaterThan(0.9);
    // FALLEN says where it lies (the blood pool gathers by it): pelvis, chest and head along the fall.
    const start = { x: 5, y: 5 };
    expect(end.pelvis.x - start.x).toBeCloseTo(FALLEN.pelvis, 1);
    expect(end.chest.x - start.x).toBeCloseTo(FALLEN.chest, 1);
    expect(end.head.x - start.x).toBeCloseTo(FALLEN.head, 1);
  });
});

describe("keyframed actions", () => {
  test("a magazine reload takes the mag out, fetches a new one and seats it", () => {
    const st = createActions();
    const T = WEAPONS.carbine.reloadTime;
    const seen: number[] = [];
    const stages: [number, "start" | "magOut" | "magIn" | "bolt"][] = [
      [0, "start"],
      [0.15, "magOut"],
      [0.6, "magIn"],
      [0.8, "bolt"],
    ];
    for (let t = 0; t < T; t += 0.02) {
      const cur = stages.filter(([f]) => t >= f * T).at(-1)!;
      st.reload = { stage: cur[1], stageStart: cur[0] * T, weapon: "carbine" };
      const m = actionLayer(st, t, "carbine", 0).mag;
      if (seen.at(-1) !== m) seen.push(m);
    }
    expect(seen).toEqual([MAG_STATE.In, MAG_STATE.InHand, MAG_STATE.Out, MAG_STATE.InHand, MAG_STATE.In]);
  });

  test("a switch lowers the old weapon, then raises the new one", () => {
    const st = createActions();
    st.draw = { at: 1, dur: 0.9, from: "carbine", to: "sidearm" };
    const early = actionLayer(st, 1.2, "sidearm", 0);
    const late = actionLayer(st, 1.8, "sidearm", 0);
    const done = actionLayer(st, 2, "sidearm", 0);
    expect(early.shown).toBe("carbine");
    expect(early.gun.pitch).toBeLessThan(-0.2);
    expect(late.shown).toBe("sidearm");
    expect(done.gun.pitch).toBe(0);
  });
});

describe("anchors", () => {
  test("without a pose: the muzzle is out along the aim at gun height, the port to the right", () => {
    const s = createSoldier(1, { name: "a", team: 0, x: 10, y: 10, aim: Math.PI / 2 });
    const m = muzzleAnchor(s, "carbine", s.aim, null);
    expect(m.y).toBeGreaterThan(10.7);
    expect(Math.abs(m.x - 10)).toBeLessThan(0.2);
    expect(m.z).toBeGreaterThan(1.2);
    expect(m.dirY).toBeCloseTo(1, 6);
    const e = ejectAnchor(s, "carbine", s.aim, null);
    // Facing +y (down the screen), the right hand side is -x.
    expect(e.dirX).toBeLessThan(-0.5);
    expect(e.z).toBeGreaterThan(1.2);
  });

  test("with a pose: the muzzle is the drawn gun's muzzle, taken from body space to the world", () => {
    const s = createSoldier(1, { name: "a", team: 0, x: 5, y: 5, aim: 0 });
    // The rig works in body space (rig/space.ts): the world shrunk by the draw scale about the origin.
    const rig = new SoldierRig(1, toBody(5), toBody(5), 0);
    const { poses } = drive(rig, { x: toBody(5), y: toBody(5), t: 0 }, 0, 0, 0.2, 0.5);
    const p = poses.at(-1)!;
    const m = muzzleAnchor(s, "carbine", 0.2, p);
    // A weapon the pose does not hold falls back to the ready hold.
    expect(muzzleAnchor(s, "sidearm", 0.2, p).x).toBeLessThan(m.x - 0.1);
    const tip = worldPoint(weaponPoint(p.weapon.origin, p.weapon.yaw, p.weapon.pitch, { x: WEAPON_GEOMETRY.carbine.muzzle, y: 0, z: WEAPON_GEOMETRY.carbine.bore }));
    expect(dist3(m, tip)).toBeLessThan(1e-9);
    // Out past the sim's muzzle distance, at about the drawn gun's height, pointing along the aim.
    expect(Math.hypot(m.x - 5, m.y - 5)).toBeGreaterThan(0.85);
    expect(m.z).toBeGreaterThan(1.35);
    expect(Math.hypot(m.dirX, m.dirY, m.dirZ)).toBeCloseTo(1, 9);
    expect(Math.abs(angleDiff(Math.atan2(m.dirY, m.dirX), 0.2))).toBeLessThan(0.1);
  });

  test("standing still, the ready hold (no pose) matches the drawn muzzle", () => {
    const s = createSoldier(1, { name: "a", team: 0, x: 7, y: 3, aim: 1 });
    const rig = new SoldierRig(1, toBody(7), toBody(3), 1);
    const aim = { x: 7 + Math.cos(1) * 40, y: 3 + Math.sin(1) * 40 };
    let p = rig.pose;
    for (let i = 0; i < 90; i++) {
      p = rig.update({ x: toBody(7), y: toBody(3), aim: 1, aimX: toBody(aim.x), aimY: toBody(aim.y), inHand: "carbine", grenadeHold: 0, time: i / 60, dt: 1 / 60 });
    }
    expect(dist3(muzzleAnchor(s, "carbine", 1, p), muzzleAnchor(s, "carbine", 1, null))).toBeLessThan(0.03);
  });
  test("the magazine well is under the drawn gun, behind the muzzle, and a magazine falls from it", () => {
    const s = createSoldier(1, { name: "a", team: 0, x: 4, y: 6, aim: 0 });
    const rig = new SoldierRig(1, toBody(4), toBody(6), 0);
    const { poses } = drive(rig, { x: toBody(4), y: toBody(6), t: 0 }, 0, 0, 0, 0.5);
    const p = poses.at(-1)!;
    const well = magAnchor(s, "carbine", 0, p);
    const muzzle = muzzleAnchor(s, "carbine", 0, p);
    expect(well.x).toBeGreaterThan(4.2);
    expect(well.x).toBeLessThan(muzzle.x - 0.3);
    expect(well.z).toBeGreaterThan(1.2);
    expect(well.z).toBeLessThan(muzzle.z);
    expect(well.dirZ).toBeCloseTo(-1, 9);
    // Written into `out` when given: no allocation.
    const out = { x: 0, y: 0, z: 0, dirX: 0, dirY: 0, dirZ: 0 };
    expect(magAnchor(s, "carbine", 0, p, out)).toBe(out);
    expect(out.x).toBeCloseTo(well.x, 9);
  });
});
