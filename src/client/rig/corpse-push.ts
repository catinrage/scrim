/**
 * Bodies shoved by a blast (feedback round: "explosions should have effect on
 * ... bodies"). An HE throws the fallen away from it — they slide, lift a
 * little, spin and rock onto a side and back, bounce and settle — while the
 * blood pool stays where they bled. How hard is the sim's rule
 * (sim/blast-push.ts `blastPush` × PUSH.corpse); the motion is the body's
 * own, on the client: a pivot at the pelvis in world metres, stopped by
 * solid tiles and props like a soldier's circle, and `movedPose` carries a
 * pose (body space, rig/space.ts) along with it. Pure and allocation-free
 * per step; the soldier system keeps one motion per body.
 */
import { moveCircle, type BlockQuery, type CircleObstacle } from "../../sim/collision";
import type { RigPose } from "./body";
import { DRAW_SCALE } from "./space";
import type { V3 } from "./vec";

export const CORPSE = {
  gravity: 9.8,
  /** Sliding friction on the floor (1/s): a shoved body skids, then stops. */
  slide: 5.5,
  /** Vertical speed kept when it lands hard. */
  bounce: 0.22,
  /** Spin (rad/s) per m/s of shove, and how fast the floor stops it (1/s). */
  spin: 1.3,
  spinFriction: 4,
  /** A rock onto one side and back: the roll it gets per m/s, its spring and damping. */
  roll: 0.16,
  rollSpring: 55,
  rollDamp: 6,
  /** The body's circle against walls and props (m). */
  radius: 0.4,
  /** Below this speed on the floor it rests. */
  rest: 0.04,
  /**
   * The body a blast KILLS is flung (playtest: "thrown away in the correct direction"): straight away from the blast
   * along the killing blow, `fling` m/s at the blast falling off with the distance (sim/blast-push.ts's rule, never
   * less than `flingMin` of it: the blast killed it), `flingLift` of that upward; it turns only `flingSpin` of what a
   * shove turns a body, so it lands lying along its flight — its head away from the blast.
   */
  fling: 5,
  flingMin: 0.3,
  flingLift: 0.5,
  flingSpin: 0.04,
} as const;

/** A body's motion since it fell: offset (world m) from where it lay, lift, turn and rock. */
export interface CorpseMotion {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Turn about the upright through its pelvis (rad), and its rate. */
  yaw: number;
  spin: number;
  /** Rock about its spine (rad), and its rate. */
  roll: number;
  rollRate: number;
  moving: boolean;
  /** A consuming field has swallowed this cosmetic corpse. Reset with the next life. */
  consumed?: boolean;
}

export const corpseMotion = (): CorpseMotion => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, spin: 0, roll: 0, rollRate: 0, moving: false });

/** Back where it fell, still (a respawn). */
export function resetMotion(m: CorpseMotion): void {
  Object.assign(m, corpseMotion());
  m.consumed = false;
}

/** A blast shoves the body by (vx, vy, vz) m/s; `seed` (0..1) picks which way it turns and rocks; `spin` how much it turns. */
export function shoveCorpse(m: CorpseMotion, vx: number, vy: number, vz: number, seed: number, spin = 1): void {
  m.vx += vx;
  m.vy += vy;
  m.vz += vz;
  const v = Math.hypot(vx, vy);
  const turn = seed < 0.5 ? -1 : 1;
  m.spin += turn * CORPSE.spin * spin * v * (0.6 + 0.8 * seed);
  m.rollRate += -turn * CORPSE.roll * v * 10;
  m.moving = v > 1e-4 || Math.abs(vz) > 1e-4;
}

/** What a body slides against: solid tiles and props (GameMap satisfies it). */
export interface CorpseWorld extends BlockQuery {
  readonly obstacles: readonly CircleObstacle[];
}

/**
 * Advance the motion by dt: fly, land, skid and slow, turn and rock back
 * flat; a wall or a prop stops the pivot at (baseX, baseY) + offset.
 */
export function stepCorpse(m: CorpseMotion, dt: number, world: CorpseWorld, baseX: number, baseY: number): void {
  if (!m.moving || dt <= 0) return;
  const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    const airborne = m.z > 0 || m.vz > 0;
    if (airborne) {
      m.vz -= CORPSE.gravity * h;
      m.z += m.vz * h;
      if (m.z <= 0) {
        m.z = 0;
        m.vz = m.vz < -1.2 ? -m.vz * CORPSE.bounce : 0;
      }
    } else {
      const k = Math.exp(-CORPSE.slide * h);
      m.vx *= k;
      m.vy *= k;
      m.spin *= Math.exp(-CORPSE.spinFriction * h);
    }
    const px = baseX + m.x;
    const py = baseY + m.y;
    const to = moveCircle(world, world.obstacles, px, py, CORPSE.radius, m.vx * h, m.vy * h);
    if (to.hit) {
      // Against a wall: keep what slid along it, lose the rest.
      m.vx = ((to.x - px) / h) * 0.6;
      m.vy = ((to.y - py) / h) * 0.6;
    }
    m.x = to.x - baseX;
    m.y = to.y - baseY;
    m.yaw += m.spin * h;
    m.rollRate += (-CORPSE.rollSpring * m.roll - CORPSE.rollDamp * m.rollRate) * h;
    m.roll += m.rollRate * h;
  }
  const still = m.z <= 0 && m.vz === 0 && Math.hypot(m.vx, m.vy) < CORPSE.rest && Math.abs(m.roll) < 0.01 && Math.abs(m.rollRate) < 0.05;
  if (still) {
    m.vx = m.vy = m.spin = m.rollRate = m.roll = 0;
    m.moving = false;
  }
}

/** Is this motion anything but where it fell? */
export const displaced = (m: CorpseMotion): boolean => m.moving || m.x !== 0 || m.y !== 0 || m.yaw !== 0;

const SX = DRAW_SCALE.xy;
const SZ = DRAW_SCALE.z;

/**
 * `pose` (body space) carried by the motion: rocked about its spine and
 * turned about its pelvis, then moved and lifted; never below the floor.
 */
export function movedPose(pose: RigPose, m: CorpseMotion): RigPose {
  if (!displaced(m)) return pose;
  const px = pose.pelvis.x;
  const py = pose.pelvis.y;
  const pz = 0.15;
  // The spine's direction on the floor (the axis it rocks about).
  let ax = pose.head.x - px;
  let ay = pose.head.y - py;
  const al = Math.hypot(ax, ay);
  if (al > 1e-6) {
    ax /= al;
    ay /= al;
  } else {
    ax = Math.cos(pose.hipYaw);
    ay = Math.sin(pose.hipYaw);
  }
  const cr = Math.cos(m.roll);
  const sr = Math.sin(m.roll);
  const cy = Math.cos(m.yaw);
  const sy = Math.sin(m.yaw);
  const dx = m.x / SX;
  const dy = m.y / SX;
  const dz = m.z / SZ;
  const turn = (v: V3, point: boolean): V3 => {
    // Rodrigues about the horizontal axis a (through the pivot for points).
    const x = point ? v.x - px : v.x;
    const y = point ? v.y - py : v.y;
    const z = point ? v.z - pz : v.z;
    const along = x * ax + y * ay;
    // a × v for a = (ax, ay, 0).
    const cx = ay * z;
    const cyv = -ax * z;
    const cz = ax * y - ay * x;
    const rx = x * cr + cx * sr + ax * along * (1 - cr);
    const ry = y * cr + cyv * sr + ay * along * (1 - cr);
    const rz = z * cr + cz * sr;
    // Then the turn about the upright.
    const tx = rx * cy - ry * sy;
    const ty = rx * sy + ry * cy;
    return point ? { x: px + tx + dx, y: py + ty + dy, z: pz + rz + dz } : { x: tx, y: ty, z: rz };
  };
  const out: RigPose = {
    ...pose,
    pelvis: turn(pose.pelvis, true),
    chest: turn(pose.chest, true),
    chestForward: turn(pose.chestForward, false),
    head: turn(pose.head, true),
    hipL: turn(pose.hipL, true),
    hipR: turn(pose.hipR, true),
    kneeL: turn(pose.kneeL, true),
    kneeR: turn(pose.kneeR, true),
    ankleL: turn(pose.ankleL, true),
    ankleR: turn(pose.ankleR, true),
    shoulderL: turn(pose.shoulderL, true),
    shoulderR: turn(pose.shoulderR, true),
    elbowL: turn(pose.elbowL, true),
    elbowR: turn(pose.elbowR, true),
    handL: turn(pose.handL, true),
    handR: turn(pose.handR, true),
    weapon: { ...pose.weapon, origin: turn(pose.weapon.origin, true), yaw: pose.weapon.yaw + m.yaw },
    hipYaw: pose.hipYaw + m.yaw,
    headYaw: pose.headYaw + m.yaw,
    footYawL: pose.footYawL + m.yaw,
    footYawR: pose.footYawR + m.yaw,
    aim: pose.aim + m.yaw,
  };
  const stand = turn({ x: pose.x, y: pose.y, z: pz }, true);
  out.x = stand.x;
  out.y = stand.y;
  // Rocked onto a side, a flung arm must not sink into the floor.
  const low = Math.min(out.hipL.z, out.hipR.z, out.kneeL.z, out.kneeR.z, out.ankleL.z, out.ankleR.z, out.elbowL.z, out.elbowR.z, out.handL.z, out.handR.z, out.head.z, out.shoulderL.z, out.shoulderR.z);
  const floor = 0.05;
  if (low < floor) lift(out, floor - low);
  return out;
}

function lift(p: RigPose, dz: number): void {
  for (const k of ["pelvis", "chest", "head", "hipL", "hipR", "kneeL", "kneeR", "ankleL", "ankleR", "shoulderL", "shoulderR", "elbowL", "elbowR", "handL", "handR"] as const) {
    p[k] = { x: p[k].x, y: p[k].y, z: p[k].z + dz };
  }
  p.weapon = { ...p.weapon, origin: { x: p.weapon.origin.x, y: p.weapon.origin.y, z: p.weapon.origin.z + dz } };
}
