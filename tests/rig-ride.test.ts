/**
 * A rider astride a saddle (rig/ride.ts, rig/rig.ts `ride`): its pelvis on the seat and its boots on the rests, its
 * knees forward over them; it leans into a turn; a pillion's hips swivel toward its aim as far as the seat lets them,
 * its shoulders the rest of the way; off the saddle, it stands on its feet again.
 */
import { describe, expect, test } from "bun:test";
import { rideInput } from "../src/client/rides";
import { angleDiff } from "../src/core/math";
import { BODY, type RideInput, type RigInput } from "../src/client/rig/body";
import { SoldierRig } from "../src/client/rig/rig";

const DT = 1 / 60;

/** A pillion's ride: heading `heading`, its boots 0.14 ahead of the hips and 0.31 out, the pelvis 0.94 up (body units). */
function seat(heading: number, swivel: number, side = 0): RideInput {
  const r = rideInput();
  r.heading = heading;
  r.swivel = swivel;
  r.pelvis = 0.94;
  r.side = side;
  const c = Math.cos(heading);
  const n = Math.sin(heading);
  for (const [foot, s] of [[r.footL, -1], [r.footR, 1]] as const) {
    foot.x = c * 0.14 - n * s * 0.31;
    foot.y = n * 0.14 + c * s * 0.31;
    foot.z = 0.46;
  }
  return r;
}

/** Pose a rig for a second at the origin aiming along `aim`, astride `ride` (null: on its feet). */
function pose(rig: SoldierRig, aim: number, ride: RideInput | null, from = 0) {
  let p = rig.pose;
  for (let i = 0; i < 60; i++) {
    const inp: RigInput = { x: 0, y: 0, aim, aimX: Math.cos(aim) * 6, aimY: Math.sin(aim) * 6, inHand: null, grenadeHold: 0, time: from + i * DT, dt: DT, ride };
    p = rig.update(inp);
  }
  return p;
}

describe("a rider astride a saddle", () => {
  test("its pelvis on the seat, its ankles on the rests, its knees forward of its hips and up", () => {
    const ride = seat(0, 0.2);
    const p = pose(new SoldierRig(1, 0, 0, 0), 0, ride);
    expect(p.pelvis.z).toBeCloseTo(ride.pelvis, 6);
    expect(Math.hypot(p.ankleL.x - ride.footL.x, p.ankleL.y - ride.footL.y, p.ankleL.z - ride.footL.z)).toBeLessThan(0.01);
    expect(Math.hypot(p.ankleR.x - ride.footR.x, p.ankleR.y - ride.footR.y, p.ankleR.z - ride.footR.z)).toBeLessThan(0.01);
    for (const [knee, hip] of [[p.kneeL, p.hipL], [p.kneeR, p.hipR]] as const) {
      expect(knee.x - hip.x).toBeGreaterThan(0.2);
      expect(knee.z).toBeGreaterThan(p.ankleL.z + 0.2);
    }
  });

  test("it leans into a turn: its chest goes the way it turns", () => {
    const upright = pose(new SoldierRig(1, 0, 0, 0), 0, seat(0, 0.2, 0));
    const right = pose(new SoldierRig(1, 0, 0, 0), 0, seat(0, 0.2, 0.12));
    const left = pose(new SoldierRig(1, 0, 0, 0), 0, seat(0, 0.2, -0.12));
    expect(right.chest.y - upright.chest.y).toBeGreaterThan(0.04);
    expect(left.chest.y - upright.chest.y).toBeLessThan(-0.04);
  });

  test("a pillion aiming abeam turns its hips as far as its seat lets them, its shoulders all the way", () => {
    const swivel = 0.8;
    const p = pose(new SoldierRig(1, 0, 0, 0), Math.PI / 2, seat(0, swivel));
    expect(p.hipYaw).toBeCloseTo(swivel, 2);
    const shoulders = Math.atan2(p.shoulderR.y - p.shoulderL.y, p.shoulderR.x - p.shoulderL.x) - Math.PI / 2;
    expect(Math.abs(angleDiff(shoulders, Math.PI / 2))).toBeLessThan(0.35);
  });

  test("off the saddle it stands on its feet again", () => {
    const rig = new SoldierRig(1, 0, 0, 0);
    pose(rig, 0, seat(0, 0.2));
    const p = pose(rig, 0, null, 1);
    expect(p.pelvis.z).toBeGreaterThan(BODY.pelvisHeight - 0.05);
    expect(p.ankleL.z).toBeLessThan(BODY.ankleHeight + 0.02);
  });
});
