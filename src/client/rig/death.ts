/**
 * Death (PLAN §5 "A short fall along the killing shot, arms loose"): the
 * knees buckle, then the body tips over about the hips along the direction
 * the killing blow travelled and lands with a small bounce, arms flopping
 * out behind the shoulders. The weapon is already on the floor (the sim
 * drops it as a DroppedWeapon). Pure: a pose from the pose at the moment of
 * death, the fall direction and the time since.
 */
import { clamp, easeOutBack, easeOutCubic } from "../../core/math";
import { BODY, MAG_STATE, type RigPose } from "./body";
import { solveTwoBone } from "./ik";
import { add, addScaled, cross, mix3, norm, rotAxis, scale, v3, type V3 } from "./vec";

/** Seconds from the blow to lying still. */
export const FALL_TIME = 0.75;

/** How far the pelvis slides along the fall: while the knees go, then as it lands. */
const SINK_SLIDE = 0.15;
const FALL_SLIDE = 0.6;

/**
 * Where the body lies once still, as distances along the fall from where it
 * stood (body space; × DRAW_SCALE.xy in the world): the pelvis, the chest and
 * the head. The effects gather the blood pool under the upper body by it.
 */
export const FALLEN = {
  pelvis: SINK_SLIDE + FALL_SLIDE,
  chest: SINK_SLIDE + FALL_SLIDE + BODY.chestRise,
  head: SINK_SLIDE + FALL_SLIDE + BODY.headHeight - BODY.pelvisHeight,
} as const;

export interface DeathInfo {
  /** Pose when the blow landed. */
  from: RigPose;
  /** Direction the killing blow travelled (the body falls along it). */
  angle: number;
  /** Stable per-body random 0..1 (which arm flops where). */
  seed: number;
}

/** Tip angle over time: a slow start as the knees go, then gravity. */
function tipAngle(t: number): number {
  const buckle = 0.3 * easeOutCubic(clamp(t / 0.25, 0, 1));
  const fall = clamp((t - 0.18) / 0.4, 0, 1);
  const bounce = t > 0.58 ? Math.sin(clamp((t - 0.58) / 0.17, 0, 1) * Math.PI) * 0.08 : 0;
  return Math.min(Math.PI / 2, buckle + (Math.PI / 2 - buckle) * fall * fall) - bounce;
}

/** The body `t` seconds after the killing blow. */
export function deathPose(d: DeathInfo, t: number): RigPose {
  const p = d.from;
  const u = v3(Math.cos(d.angle), Math.sin(d.angle), 0);
  const lat = v3(-u.y, u.x, 0);
  const base = v3(p.x, p.y, 0);
  const phi = tipAngle(t);
  const fall = clamp(phi / (Math.PI / 2), 0, 1);
  const axis = norm(cross(v3(0, 0, 1), u));
  const spine = rotAxis(v3(0, 0, 1), axis, phi);
  // The pelvis sinks as the knees go, then slides along the fall and lands.
  const sink = easeOutCubic(clamp(t / 0.3, 0, 1));
  const pelvis = v3(
    base.x + u.x * (SINK_SLIDE * sink + FALL_SLIDE * fall * fall),
    base.y + u.y * (SINK_SLIDE * sink + FALL_SLIDE * fall * fall),
    Math.max(0.14, BODY.pelvisHeight - 0.3 * sink - 0.5 * fall),
  );
  const chest = addScaled(pelvis, spine, BODY.chestRise);
  const head = add(addScaled(pelvis, spine, BODY.headHeight - BODY.pelvisHeight), v3(0, 0, -0.03 * fall));
  const forward = rotAxis(p.chestForward, axis, phi);
  const shoulderAt = (side: number): V3 => addScaled(addScaled(pelvis, spine, BODY.shoulderHeight - BODY.pelvisHeight), lat, side * BODY.shoulderHalfWidth);
  const shoulderL = shoulderAt(-1);
  const shoulderR = shoulderAt(1);
  const hipYaw = d.angle;
  const hipL = addScaled(pelvis, lat, -BODY.hipHalfWidth);
  const hipR = addScaled(pelvis, lat, BODY.hipHalfWidth);
  // Feet stay where they stood, drifting apart as the legs straighten out behind.
  const spread = 0.05 * fall;
  const ankleL = v3(p.ankleL.x - lat.x * spread, p.ankleL.y - lat.y * spread, BODY.ankleHeight);
  const ankleR = v3(p.ankleR.x + lat.x * spread, p.ankleR.y + lat.y * spread, BODY.ankleHeight);
  const kneePole = norm(add(u, v3(0, 0, 1.2)));
  const legL = solveTwoBone(hipL, ankleL, BODY.thigh, BODY.shin, kneePole);
  const legR = solveTwoBone(hipR, ankleR, BODY.thigh, BODY.shin, kneePole);
  // Arms go loose: the hands trail, then flop out past the shoulders.
  const flop = easeOutBack(clamp((t - 0.12) / 0.6, 0, 1));
  const reachL = 0.25 + 0.3 * d.seed;
  const reachR = 0.55 - 0.3 * d.seed;
  const restL = v3(shoulderL.x + u.x * reachL - lat.x * 0.33, shoulderL.y + u.y * reachL - lat.y * 0.33, 0.06);
  const restR = v3(shoulderR.x + u.x * reachR + lat.x * 0.3, shoulderR.y + u.y * reachR + lat.y * 0.3, 0.06);
  const handL = mix3(p.handL, restL, flop);
  const handR = mix3(p.handR, restR, flop);
  const armL = solveTwoBone(shoulderL, handL, BODY.upperArm, BODY.forearm, norm(add(scale(lat, -1), v3(0, 0, 0.5))));
  const armR = solveTwoBone(shoulderR, handR, BODY.upperArm, BODY.forearm, norm(add(lat, v3(0, 0, 0.5))));
  return {
    x: p.x,
    y: p.y,
    aim: p.aim,
    pelvis,
    hipYaw,
    chest,
    chestForward: norm(forward, v3(0, 0, 1)),
    shoulderRoll: 0,
    head,
    headYaw: d.angle,
    bob: 0,
    hipL,
    hipR,
    kneeL: legL.mid,
    kneeR: legR.mid,
    ankleL: legL.end,
    ankleR: legR.end,
    footYawL: p.footYawL,
    footYawR: p.footYawR,
    shoulderL,
    shoulderR,
    elbowL: armL.mid,
    elbowR: armR.mid,
    handL: armL.end,
    handR: armR.end,
    weapon: { ...p.weapon, id: null, mag: MAG_STATE.In },
    fallen: fall,
  };
}
