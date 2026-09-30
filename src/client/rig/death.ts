/**
 * Death (PLAN §5 "A short fall along the killing shot, arms loose"): the
 * knees buckle, then the body tips over about the hips along the direction
 * the killing blow travelled and lands with a small bounce, arms flopping
 * out behind the shoulders. The weapon is already on the floor (the sim
 * drops it as a DroppedWeapon). Pure: a pose from the pose at the moment of
 * death, the fall direction and the time since.
 *
 * The fall stays on the body's own floor (rig/fall-room.ts finds its
 * direction and the room there, `FallLay`): with room for the full fall it
 * lies as above; with less it lies flat with a shorter slide, its feet
 * sliding out; with too little to lie flat (its back to a wall) it crumples
 * against it — the seat drops and pulls away, the back and head rest against
 * the wall, the legs slide out in front (`fallLayout`).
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

/**
 * How a body goes down (rig/fall-room.ts): its direction (rad), the floor free along it (body m; Infinity: the full
 * fall fits), behind it (body m; absent: all it needs), where its feet may slide out, and either side of its spine
 * where its arms land (body m, left then right; absent: all they need).
 */
export interface FallLay {
  angle: number;
  room: number;
  back?: number;
  side?: readonly [number, number];
}

export interface DeathInfo {
  /** Pose when the blow landed. */
  from: RigPose;
  /** Direction the body falls: the killing blow's, or turned along a wall (rig/fall-room.ts). */
  angle: number;
  /** Stable per-body random 0..1 (which arm flops where). */
  seed: number;
  /** Floor free along the fall (body m): its head's centre stays inside it. Absent: the full fall fits. */
  room?: number;
  /** Floor free behind it (body m): its feet slide out no further. Absent: as far as they need. */
  back?: number;
  /** Floor free either side of its spine where the arms land (body m, left, right). Absent: as far as they need. */
  side?: readonly [number, number];
  /** How much faster than a shot body it goes down (a blast throws it off its feet: BLAST_FALL). Absent: 1. */
  rate?: number;
}

/** A body a blast kills goes over this much faster than a shot one: thrown off its feet, no knees buckling first. */
export const BLAST_FALL = 1.7;

/** Head centre above the pelvis, along the spine (body m). */
const SPINE = BODY.headHeight - BODY.pelvisHeight;
/** Shoulders above the pelvis, along the spine (body m). */
export const SHOULDERS = BODY.shoulderHeight - BODY.pelvisHeight;
/** How far a loose arm flops out past its shoulder (body m, left and right), and past its hand's reach it never goes. */
const FLOP_OUT = [0.33, 0.3] as const;
/** Furthest a hand lands along the fall past its shoulder (body m). */
export const HAND_REACH = 0.55;
/** An arm keeps this far from a solid beside it (body m): the elbow bows a little past the hand. */
const ARM_MARGIN = 0.1;
/** Crumpled against a wall: the back rests at least this far from upright (rad), leaning on it. */
const SLUMP_TIP = 0.75;
/** Hands and head keep this far inside the room (body m). */
const ROOM_MARGIN = 0.04;
/** How far a boot reaches past its ankle (body m): its heel, when the feet slide out backwards. */
const FOOT_AHEAD = 0.06;

/** The least room (body m) a body lies flat in; with less it crumples (`fallLayout`). */
export const FLAT_ROOM = SPINE + ROOM_MARGIN;

/** Where a fallen body ends, along its fall from where it stood (body m). */
export interface FallLayout {
  /** The pelvis (negative: pulled back, away from the wall). */
  slide: number;
  /** The spine's final tip from upright (rad): π/2 lying flat. */
  tip: number;
  /** How far the feet slide out, back along the fall. */
  feet: number;
}

/**
 * The end of a fall with `room` body metres of floor along it: the full fall
 * (FALLEN); lying flat with a shorter slide and the feet sliding out; or, with
 * less room than the spine is long, crumpled — tipped only as far as the room
 * lets the head go (at least SLUMP_TIP, the seat pulled back to make it), the
 * legs out in front.
 */
export function fallLayout(room = Infinity, back = Infinity): FallLayout {
  if (room >= FALLEN.head) return { slide: FALLEN.pelvis, tip: Math.PI / 2, feet: 0 };
  const r = Math.max(0, room - ROOM_MARGIN);
  const tip = r >= SPINE ? Math.PI / 2 : Math.max(SLUMP_TIP, Math.asin(r / SPINE));
  const slide = Math.min(FALLEN.pelvis, r - Math.sin(tip) * SPINE);
  return { slide, tip, feet: Math.max(0, Math.min(FALLEN.pelvis - slide, back - ROOM_MARGIN - FOOT_AHEAD)) };
}

/** Where the blood of a body that fell with `room` gathers, along its fall (body m): under the upper body. */
export function bleedAlong(room = Infinity): number {
  const l = fallLayout(room);
  const s = Math.sin(l.tip);
  // Lying: between the chest and the head; crumpled: under the seat and the chest.
  return l.tip >= Math.PI / 2 - 1e-9 ? l.slide + s * (BODY.chestRise + SPINE) * 0.5 : l.slide + s * BODY.chestRise * 0.5;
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
  const lay = fallLayout(d.room, d.back);
  const u = v3(Math.cos(d.angle), Math.sin(d.angle), 0);
  const lat = v3(-u.y, u.x, 0);
  const base = v3(p.x, p.y, 0);
  const phi = tipAngle(t) * (lay.tip / (Math.PI / 2));
  const fall = clamp(phi / lay.tip, 0, 1);
  const axis = norm(cross(v3(0, 0, 1), u));
  const spine = rotAxis(v3(0, 0, 1), axis, phi);
  // The pelvis sinks as the knees go, then slides along the fall (as far as the room lets it) and lands.
  const sink = easeOutCubic(clamp(t / 0.3, 0, 1));
  const slide = (lay.slide * (SINK_SLIDE * sink + FALL_SLIDE * fall * fall)) / (SINK_SLIDE + FALL_SLIDE);
  const pelvis = v3(base.x + u.x * slide, base.y + u.y * slide, Math.max(0.14, BODY.pelvisHeight - 0.3 * sink - 0.5 * fall));
  const chest = addScaled(pelvis, spine, BODY.chestRise);
  const head = add(addScaled(pelvis, spine, BODY.headHeight - BODY.pelvisHeight), v3(0, 0, -0.03 * fall));
  const forward = rotAxis(p.chestForward, axis, phi);
  const shoulderAt = (side: number): V3 => addScaled(addScaled(pelvis, spine, BODY.shoulderHeight - BODY.pelvisHeight), lat, side * BODY.shoulderHalfWidth);
  const shoulderL = shoulderAt(-1);
  const shoulderR = shoulderAt(1);
  const hipYaw = d.angle;
  const hipL = addScaled(pelvis, lat, -BODY.hipHalfWidth);
  const hipR = addScaled(pelvis, lat, BODY.hipHalfWidth);
  // Feet stay where they stood, drifting apart as the legs straighten out behind (sliding out when the room is short).
  const spread = 0.05 * fall;
  const out = lay.feet * fall * fall;
  const ankleL = v3(p.ankleL.x - lat.x * spread - u.x * out, p.ankleL.y - lat.y * spread - u.y * out, BODY.ankleHeight);
  const ankleR = v3(p.ankleR.x + lat.x * spread - u.x * out, p.ankleR.y + lat.y * spread - u.y * out, BODY.ankleHeight);
  const kneePole = norm(add(u, v3(0, 0, 1.2)));
  const legL = solveTwoBone(hipL, ankleL, BODY.thigh, BODY.shin, kneePole);
  const legR = solveTwoBone(hipR, ankleR, BODY.thigh, BODY.shin, kneePole);
  // Arms go loose: the hands trail, then flop out past the shoulders.
  const flop = easeOutBack(clamp((t - 0.12) / 0.6, 0, 1));
  // Flung past the shoulders, never past the room (short of a wall they rest by the body).
  const handRoom = (d.room ?? Infinity) - ROOM_MARGIN - lay.slide - Math.sin(lay.tip) * SHOULDERS;
  const reachL = Math.min(0.25 + 0.3 * d.seed, handRoom);
  const reachR = Math.min(HAND_REACH - 0.3 * d.seed, handRoom);
  // Out to the side as far as the floor there lets them (a wall beside it: tucked in, the elbow bent up).
  const outL = clamp((d.side?.[0] ?? Infinity) - BODY.shoulderHalfWidth - ARM_MARGIN, -0.12, FLOP_OUT[0]);
  const outR = clamp((d.side?.[1] ?? Infinity) - BODY.shoulderHalfWidth - ARM_MARGIN, -0.12, FLOP_OUT[1]);
  const restL = v3(shoulderL.x + u.x * reachL - lat.x * outL, shoulderL.y + u.y * reachL - lat.y * outL, 0.06);
  const restR = v3(shoulderR.x + u.x * reachR + lat.x * outR, shoulderR.y + u.y * reachR + lat.y * outR, 0.06);
  const handL = mix3(p.handL, restL, flop);
  const handR = mix3(p.handR, restR, flop);
  const bowL = clamp(outL / FLOP_OUT[0], 0, 1);
  const bowR = clamp(outR / FLOP_OUT[1], 0, 1);
  const armL = solveTwoBone(shoulderL, handL, BODY.upperArm, BODY.forearm, norm(add(scale(lat, -bowL), v3(0, 0, 0.5))));
  const armR = solveTwoBone(shoulderR, handR, BODY.upperArm, BODY.forearm, norm(add(scale(lat, bowR), v3(0, 0, 0.5))));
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
