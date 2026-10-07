/**
 * Planted feet (PLAN §5 "Legs follow movement"): the Warden's stepping from
 * Sonic Sense with two legs. Each boot stays where it was planted; once the
 * body has carried on past the stride (the sim's footstep distance, so boots
 * land with the footstep sounds), the next foot in turn lifts and swings to
 * its next plant point, ahead of the body along the movement. The rule knows
 * nothing about forward, sideways or backwards, so strafing and backpedalling
 * step correctly with no special cases. A foot left far off its spot (a sharp
 * turn, a shove) steps at once; standing still, feet that ended up off their
 * rest spots (after a stop or a turn) shuffle home one at a time.
 *
 * Pure and deterministic: the state is plain numbers, advanced by stepGait()
 * — which allocates nothing (its scratch is this module's: never re-entered).
 */
import { MOVE } from "../../sim/soldiers";
import { angleDiff, clamp, easeInOutSine, smoothstep } from "../../core/math";
import { DRAW_SCALE } from "./space";

export interface Foot {
  /** Ground position and heading of the boot (while swinging: where it is now). */
  x: number;
  y: number;
  yaw: number;
  fromX: number;
  fromY: number;
  fromYaw: number;
  toX: number;
  toY: number;
  toYaw: number;
  /** -1 planted, else swing progress 0..1. */
  t: number;
  /** Seconds the current swing takes. */
  dur: number;
  /** Height of the boot off the ground now, and at the top of this swing (m). */
  lift: number;
  liftMax: number;
}

export interface Gait {
  feet: [Foot, Foot];
  /** Seconds spent slow enough to count as standing. */
  idle: number;
  /** In stride (moving). */
  striding: boolean;
  /** Foot that started the last swing (alternation). */
  last: 0 | 1;
  /** Swings started so far (tests, footfall counting). */
  steps: number;
  // appended (the armours' gaits: rig/gait-styles.ts)
  /** Swings ended so far: boots set down (a heavy gait's dip at each). */
  plants: number;
}

export interface GaitInput {
  /** Body position on the floor and its (smoothed) velocity. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Which way the hips point: the feet's rest spots turn with them. */
  hipYaw: number;
  /** Rest spots of the left and right foot in the hip frame (forward, right). */
  rest: readonly (readonly [number, number])[];
  dt: number;
  /** Steps this share of their usual length (1 when absent; shorter crouched: rig/crouch.ts). */
  stride?: number;
  // appended (the armours' gaits: rig/gait-styles.ts)
  /** A swing lasts this many times as long, a boot lifts this many times as high (1 when absent). */
  swing?: number;
  lift?: number;
  /** How a boot comes down: 0 (absent) a smooth arc .. 1 lifted early, carried and slammed down at the end. */
  slam?: number;
}

export const GAIT = {
  /** Longest step (body-space m): the sim's footstep distance in the world, so boots land with the footstep sounds. */
  maxStep: MOVE.stride / DRAW_SCALE.xy,
  minStep: 0.3,
  /** Speeds between which the gait blends from shuffling to striding. */
  moveFrom: 0.25,
  moveTo: 0.9,
  /** A foot lands this many steps ahead of its rest spot: it leaves as far behind as it landed ahead. */
  lead: 0.575,
  /** A planted foot this many steps off its spot steps at once (a sharp turn). */
  catchUp: 1.35,
  /** A planted foot this far off its rest spot (m) or turned this far (rad) shuffles home when standing. */
  settleDist: 0.09,
  settleYaw: 0.55,
  /** Seconds of standing before feet shuffle home, and a shuffle's length. */
  settleDelay: 0.06,
  settleTime: 0.2,
  /** A swing lasts this share of the time the body takes to cover a step. */
  swingShare: 0.85,
  /** The first swing starting off lasts at most this long (s): the body is at full speed a tenth of a second later. */
  startSwing: 0.14,
  /** The next foot may push off once the other is this far through its swing (a short flight when starting off). */
  overlap: 0.6,
  minSwing: 0.1,
  maxSwing: 0.32,
  /** Boots splay outward from the hips (rad). */
  splay: 0.14,
  /** Beyond this (m) a foot is simply placed (a teleport, a respawn). */
  snapDist: 1.6,
} as const;

function makeFoot(x: number, y: number, yaw: number): Foot {
  return { x, y, yaw, fromX: x, fromY: y, fromYaw: yaw, toX: x, toY: y, toYaw: yaw, t: -1, dur: GAIT.settleTime, lift: 0, liftMax: 0 };
}

/** Where a boot goes: a point on the floor and its heading. */
export interface Spot {
  x: number;
  y: number;
  yaw: number;
}

/** Rest spot of foot i for a body at (x, y) with hips at hipYaw. */
export const restSpot = (i: 0 | 1, x: number, y: number, hipYaw: number, rest: GaitInput["rest"]): Spot => restSpotTo({ x: 0, y: 0, yaw: 0 }, i, x, y, hipYaw, rest);

/** restSpot into `out`. */
function restSpotTo(out: Spot, i: 0 | 1, x: number, y: number, hipYaw: number, rest: GaitInput["rest"]): Spot {
  const spot = rest[i];
  const f = spot ? spot[0] : 0;
  const r = spot ? spot[1] : i === 0 ? -0.12 : 0.12;
  const c = Math.cos(hipYaw);
  const s = Math.sin(hipYaw);
  out.x = x + c * f - s * r;
  out.y = y + s * f + c * r;
  out.yaw = hipYaw + (i === 0 ? -GAIT.splay : GAIT.splay);
  return out;
}

/** Feet standing at their rest spots. */
export function createGait(x: number, y: number, hipYaw: number, rest: GaitInput["rest"]): Gait {
  const l = restSpot(0, x, y, hipYaw, rest);
  const r = restSpot(1, x, y, hipYaw, rest);
  return { feet: [makeFoot(l.x, l.y, l.yaw), makeFoot(r.x, r.y, r.yaw)], idle: 1, striding: false, last: 1, steps: 0, plants: 0 };
}

/** Step length for a speed: short shuffles when slow, the full stride from a brisk walk up. */
export const stepLength = (speed: number, k = 1): number => clamp(0.2 + speed * 0.22, GAIT.minStep, GAIT.maxStep) * k;

/** Where foot i wants to be (into `out`): its rest spot, a little over half a step ahead along the movement. */
function footTarget(out: Spot, i: 0 | 1, inp: GaitInput, speed: number, moving: number): Spot {
  restSpotTo(out, i, inp.x, inp.y, inp.hipYaw, inp.rest);
  if (speed < 1e-4) return out;
  const lead = stepLength(speed, inp.stride) * GAIT.lead * moving;
  out.x = out.x + (inp.vx / speed) * lead;
  out.y = out.y + (inp.vy / speed) * lead;
  return out;
}

/** stepGait's scratch: where each foot wants to be, how far off it (and turned from it) each is, a rest spot. */
const targets: readonly [Spot, Spot] = [
  { x: 0, y: 0, yaw: 0 },
  { x: 0, y: 0, yaw: 0 },
];
const off: readonly [{ d: number; yaw: number }, { d: number; yaw: number }] = [
  { d: 0, yaw: 0 },
  { d: 0, yaw: 0 },
];
const spotScratch: Spot = { x: 0, y: 0, yaw: 0 };
/** Foot k (0 left, 1 right) as the index type. */
const foot = (k: number): 0 | 1 => (k === 0 ? 0 : 1);

/** Seconds a stride swing takes at this speed (it fits in the time the body takes to cover a step). */
const swingTime = (speed: number, k = 1, slow = 1): number => clamp((GAIT.swingShare * stepLength(speed, k)) / Math.max(speed, 0.1), GAIT.minSwing, GAIT.maxSwing) * slow;

/**
 * Swinging feet travel toward where their target will be when they come
 * down; a stride swing speeds up with the body (the first step of a sprint).
 */
function swingFeet(g: Gait, inp: GaitInput, targets: readonly Spot[], speed: number): void {
  for (let n = 0; n < 2; n++) {
    const i = foot(n);
    const f = g.feet[i];
    if (f.t < 0) continue;
    if (g.striding) f.dur = Math.min(f.dur, swingTime(speed, inp.stride, inp.swing));
    const tg = targets[i]!;
    const ahead = f.dur * (1 - f.t);
    f.toX = tg.x + inp.vx * ahead;
    f.toY = tg.y + inp.vy * ahead;
    f.toYaw = tg.yaw;
    f.t = Math.min(1, f.t + inp.dt / Math.max(f.dur, 1e-3));
    // A slammed step (a heavy gait's) is carried forward early and high, and dropped at the end.
    const slam = inp.slam ?? 0;
    const k = slam > 0 ? easeInOutSine(f.t) + (1 - (1 - f.t) * (1 - f.t) - easeInOutSine(f.t)) * slam : easeInOutSine(f.t);
    f.x = f.fromX + (f.toX - f.fromX) * k;
    f.y = f.fromY + (f.toY - f.fromY) * k;
    f.yaw = f.fromYaw + angleDiff(f.fromYaw, f.toYaw) * k;
    const arc = Math.sin(Math.PI * f.t);
    f.lift = (slam > 0 ? arc + (smoothstep(0, 0.32, f.t) * (1 - smoothstep(0.8, 1, f.t)) - arc) * slam : arc) * f.liftMax;
    if (f.t >= 1) {
      f.t = -1;
      f.lift = 0;
      g.plants++;
    }
  }
}

function lift(g: Gait, i: 0 | 1, dur: number, height: number): void {
  const f = g.feet[i];
  f.t = 0;
  f.fromX = f.x;
  f.fromY = f.y;
  f.fromYaw = f.yaw;
  f.dur = dur;
  f.liftMax = height;
  g.last = i;
  g.steps++;
}

/** Advance the feet by one frame. */
export function stepGait(g: Gait, inp: GaitInput): void {
  const speed = Math.hypot(inp.vx, inp.vy);
  const moving = smoothstep(GAIT.moveFrom, GAIT.moveTo, speed);
  const step = stepLength(speed, inp.stride);
  footTarget(targets[0], 0, inp, speed, moving);
  footTarget(targets[1], 1, inp, speed, moving);
  swingFeet(g, inp, targets, speed);
  for (let k = 0; k < 2; k++) {
    const i = foot(k);
    const f = g.feet[i];
    const tg = targets[i];
    const d = Math.hypot(f.x - tg.x, f.y - tg.y);
    if (f.t < 0 && d > GAIT.snapDist) place(f, tg);
    off[i].d = Math.min(d, GAIT.snapDist);
    off[i].yaw = Math.abs(angleDiff(f.yaw, tg.yaw));
  }
  const both = g.feet[0].t < 0 && g.feet[1].t < 0;

  if (moving > 0.05) {
    g.idle = 0;
    const height = (0.03 + 0.022 * speed) * (inp.lift ?? 1);
    const lead = step * GAIT.lead * moving;
    if (!g.striding) {
      g.striding = true;
      const swinging = g.feet[0].t >= 0 ? 0 : g.feet[1].t >= 0 ? 1 : null;
      if (swinging === null) {
        // Starting off: the foot further from its spot leads at once, quickly (the body is at speed in 0.1 s).
        lift(g, off[0].d >= off[1].d ? 0 : 1, Math.min(swingTime(speed, inp.stride, inp.swing), GAIT.startSwing), height);
        return;
      }
      // A shuffle under way becomes the first step, quickened.
      const f = g.feet[swinging];
      f.dur = Math.min(f.dur, GAIT.startSwing);
      f.liftMax = Math.max(f.liftMax, height);
      g.last = swinging;
    }
    // The next foot in turn goes once it is as far behind its rest spot as a foot lands ahead of it (in a
    // steady stride: a step after the last one went), the other down or nearly. Starting off that is half a
    // step, so the trailing leg never stretches out behind; after a turn the rhythm re-forms from where the
    // feet really are.
    const next = otherFoot(g.last);
    const prev = g.feet[g.last];
    if (g.feet[next].t < 0 && (prev.t < 0 || prev.t > GAIT.overlap) && behindSpot(g, next, inp, speed) >= lead) {
      lift(g, next, swingTime(speed, inp.stride, inp.swing), height);
      return;
    }
    // A planted foot left far off its spot (a sharp turn, a shove) goes as the other comes down.
    for (let k = 0; k < 2; k++) {
      const i = foot(k);
      const o = g.feet[otherFoot(i)];
      if (g.feet[i].t < 0 && off[i].d > step * GAIT.catchUp && (o.t < 0 || o.t > 0.5)) {
        lift(g, i, swingTime(speed, inp.stride, inp.swing), height);
        return;
      }
    }
    return;
  }
  g.striding = false;
  g.idle += inp.dt;
  if (!both || g.idle < GAIT.settleDelay) return;
  // Standing: shuffle the foot that is furthest off home.
  const s0 = homeScore(0);
  const s1 = homeScore(1);
  if (s0 < 0 && s1 < 0) return;
  lift(g, s0 >= s1 ? 0 : 1, GAIT.settleTime, 0.025);
}

/** How far foot i is off home, if far enough to shuffle there (−1: it is home): from stepGait's `off`. */
const homeScore = (i: 0 | 1): number => (off[i].d > GAIT.settleDist || off[i].yaw > GAIT.settleYaw ? off[i].d + off[i].yaw * 0.1 : -1);

/** How far (m) foot i stands behind its rest spot along the movement (negative: ahead of it). */
function behindSpot(g: Gait, i: 0 | 1, inp: GaitInput, speed: number): number {
  if (speed < 1e-4) return 0;
  const f = g.feet[i];
  const spot = restSpotTo(spotScratch, i, inp.x, inp.y, inp.hipYaw, inp.rest);
  return -((f.x - spot.x) * inp.vx + (f.y - spot.y) * inp.vy) / speed;
}

const otherFoot = (i: 0 | 1): 0 | 1 => (i === 0 ? 1 : 0);

function place(f: Foot, tg: Spot): void {
  f.x = f.fromX = f.toX = tg.x;
  f.y = f.fromY = f.toY = tg.y;
  f.yaw = f.fromYaw = f.toYaw = tg.yaw;
  f.t = -1;
  f.lift = 0;
}

/** Put both feet at their rest spots at once (teleport, respawn). */
export function snapGait(g: Gait, x: number, y: number, hipYaw: number, rest: GaitInput["rest"]): void {
  place(g.feet[0], restSpot(0, x, y, hipYaw, rest));
  place(g.feet[1], restSpot(1, x, y, hipYaw, rest));
  g.idle = 1;
  g.striding = false;
}

/**
 * Carry the gait through a portal (the portal gun): every boot — where it is, and where its swing is from and to —
 * moved by `carry` (a point by the jump) and turned by `turn`, so the stride goes on out of the other end.
 */
export function carryGait(g: Gait, carry: (x: number, y: number, out: { x: number; y: number }) => void, turn: number): void {
  const at = { x: 0, y: 0 };
  for (const f of g.feet) {
    carry(f.x, f.y, at);
    f.x = at.x;
    f.y = at.y;
    carry(f.fromX, f.fromY, at);
    f.fromX = at.x;
    f.fromY = at.y;
    carry(f.toX, f.toY, at);
    f.toX = at.x;
    f.toY = at.y;
    f.yaw += turn;
    f.fromYaw += turn;
    f.toYaw += turn;
  }
}

/** Where the gait is in its cycle: the swinging foot (-1: both planted) and how far through its swing. */
export interface GaitPhase {
  foot: -1 | 0 | 1;
  t: number;
}

/** Where the gait is in its cycle, for sway and bob (into `out`, or a new one). */
export function gaitPhase(g: Gait, out: GaitPhase = { foot: -1, t: 0 }): GaitPhase {
  const l = g.feet[0];
  const r = g.feet[1];
  if (l.t >= 0 && (r.t < 0 || l.t < r.t)) {
    out.foot = 0;
    out.t = l.t;
  } else if (r.t >= 0) {
    out.foot = 1;
    out.t = r.t;
  } else {
    out.foot = -1;
    out.t = 0;
  }
  return out;
}
