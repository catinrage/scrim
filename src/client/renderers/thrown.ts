/**
 * A thrown thing in the world — a grenade in flight, bouncing, rolling and at
 * rest, and later any projectile with a model — drawn with its item's model
 * (the `model` shader: client/looks/model-draw.ts) and a soft footprint on the
 * ground cast along the sun (the grenade shader's shadow mode), so the eye
 * reads how high it flies.
 *
 * How it is turned (`ThrownPose`, kept per entity by the projectile renderer)
 * comes from the sim's grenade: its header's `angle` is its tumble in the air
 * and its roll on the ground (the sim spins it by speed ÷ radius while it
 * rolls), its velocity its heading. In the air it tumbles end over end along
 * its heading (pitch). Down on the floor (the sim rolls it, vz exactly 0, or
 * it rests) it lies on its side: landing with some speed it rolls, its long
 * axis across its path, turning about it with the sim's angle; landing slow it
 * flops flat the way it tumbled and slides to a stop. It settles from one pose
 * to the next the shortest way round over SETTLE s (a slerp), and turns the
 * same way when a wall or a blast sends it off another way; a canister rolling
 * back off a wall keeps its axis and rolls the other way.
 */
import type { CameraView } from "../../render/frame";
import { modelBounds } from "../../render/model-atlas";
import type { DrawLists } from "../frame-builder";
import { NO_ANIM2, drawModel, placeOf } from "../looks/model-draw";
import { modelAt } from "../looks/models";
import { angleBetween, copyQuat, fromTurn, quat, rotate, slerp, toTurn, type Quat, type Turn } from "./orient";

/** Entity draw order (as the grenade sprites had): its footprint under everything that stands, the body over bodies. */
export const THROWN_ORDER = { shadow: 1, body: 7 } as const;
/** s it takes to settle from tumbling to lying on its side (and back, or onto a new heading). */
export const SETTLE = 0.16;
/** m/s: slower than this its heading is kept (it stopped, or barely moves). */
const HEADING_SPEED = 0.25;
/** m/s: down on the floor faster than this it rolls; slower, it lies flat the way it came down. */
export const ROLL_SPEED = 0.5;
/** rad: a heading or an axis that turns further than this in one frame is a jump (a wall, a blast): it settles into it. */
const JUMP = 0.35;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** What the sim says of a thrown thing this frame. */
export interface ThrownState {
  vx: number;
  vy: number;
  vz: number;
  /** Its tumble or roll (rad), interpolated. */
  angle: number;
  /** Down on the floor: rolling (the sim's vz is exactly 0 then) or at rest. */
  lying: boolean;
}

/** In the air, rolling on its side across its path, or lying flat where it flopped. */
export const THROWN_MODE = { Air: 0, Rolling: 1, Flat: 2 } as const;
export type ThrownMode = (typeof THROWN_MODE)[keyof typeof THROWN_MODE];

/** How one thrown thing is turned, frame to frame (client-side, per entity). */
export class ThrownPose {
  /** The way it last travelled (rad). */
  heading = 0;
  mode: ThrownMode = THROWN_MODE.Air;
  /** Lying: the yaw of its long axis. */
  axis = 0;
  /** Rolling: which way it rolls about its axis (+1: its top toward its heading), and what is added to the sim's angle. */
  private sign = 1;
  private base = 0;
  /** Flat: its roll as it came down. */
  private flat = 0;
  /** The orientation drawn, the target, and a settle under way (from, when it started; -1: none). */
  readonly q: Quat = quat();
  private readonly target: Quat = quat();
  private readonly from: Quat = quat();
  private t0 = -1;
  private fresh = true;

  /** The orientation at `time` (s, game time) for the state `s`: into `q`. */
  update(time: number, s: ThrownState): Quat {
    const speed = Math.hypot(s.vx, s.vy);
    const lastHeading = this.heading;
    if (speed > HEADING_SPEED || this.fresh) this.heading = speed > 1e-6 ? Math.atan2(s.vy, s.vx) : this.heading;
    const was = this.mode;
    const mode = !s.lying ? THROWN_MODE.Air : was === THROWN_MODE.Rolling || speed > ROLL_SPEED ? THROWN_MODE.Rolling : this.fresh || was === THROWN_MODE.Air ? THROWN_MODE.Flat : was;
    let jumped = !this.fresh && mode !== was;
    toTurn(this.q, turn);
    if (mode === THROWN_MODE.Rolling) {
      // Its axis across its path: of the two ways, the one nearer where it lies now (it keeps its axis, rolling back).
      const lastAxis = was === THROWN_MODE.Air ? turn.yaw : this.axis;
      const a = this.heading + Math.PI / 2;
      const flip = Math.abs(wrap(a - lastAxis)) > Math.PI / 2;
      const axis = wrap(flip ? a + Math.PI : a);
      const sign = flip ? -1 : 1;
      // Its roll goes on from where it is drawn (landing), or from where it was (rolling back).
      if (was !== THROWN_MODE.Rolling) this.base = turn.roll - sign * s.angle;
      else if (sign !== this.sign) this.base += (this.sign - sign) * s.angle;
      if (was === THROWN_MODE.Rolling && Math.abs(wrap(axis - this.axis)) > JUMP) jumped = true;
      this.axis = axis;
      this.sign = sign;
      fromTurn(axis, 0, this.base + sign * s.angle, this.target);
    } else if (mode === THROWN_MODE.Flat) {
      // Down the way it came, on its side as it was turned: it slides to a stop (the sim's spin is a ball's, not its).
      if (was !== THROWN_MODE.Flat) {
        this.axis = this.fresh ? this.heading : turn.yaw;
        this.flat = this.fresh ? 0 : turn.roll;
      }
      fromTurn(this.axis, 0, this.flat, this.target);
    } else {
      if (was === THROWN_MODE.Air && !this.fresh && Math.abs(wrap(this.heading - lastHeading)) > JUMP) jumped = true;
      // End over end along its heading, its leading end dipping.
      fromTurn(this.heading, -s.angle, 0, this.target);
    }
    this.mode = mode;
    if (this.fresh) {
      this.fresh = false;
      return copyQuat(this.target, this.q);
    }
    if (jumped) {
      copyQuat(this.q, this.from);
      this.t0 = time;
    }
    const k = this.t0 < 0 ? 1 : (time - this.t0) / SETTLE;
    if (k >= 1 || k < 0 || angleBetween(this.from, this.target) < 1e-4) {
      this.t0 = -1;
      return copyQuat(this.target, this.q);
    }
    // Smooth in and out.
    return slerp(this.from, this.target, k * k * (3 - 2 * k), this.q);
  }
}

const turn: Turn = { yaw: 0, pitch: 0, roll: 0 };

/** A model's size for tumbling and lying: its half length along x, the centre of that span, and its radius about x. */
interface Size {
  half: number;
  mid: number;
  radius: number;
}
const sizes = new Map<number, Size>();

function sizeOf(row: number): Size | null {
  let s = sizes.get(row);
  if (!s) {
    const m = modelAt(row);
    if (!m) return null;
    const b = modelBounds(m);
    // Its body's radius: how far it reaches to either side (a spoon or a ring on top reaches further up, not down).
    s = { half: (b.max[0] - b.min[0]) / 2, mid: (b.min[0] + b.max[0]) / 2, radius: Math.max(-b.min[1], b.max[1], -b.min[2], 1e-3) };
    sizes.set(row, s);
  }
  return s;
}

const place = placeOf();
const world = { x: 0, y: 0, z: 0 };
const P0 = [0, 0, 0, 1];
const P1 = [0, 0, 0, 0];

/**
 * Draw model `row` turned by `q` at `scale` (life size × scale: grenades are drawn larger than life to read from
 * above), its lowest point at height `z` over (x, y) — the sim's z is its body's lowest point — and its footprint on
 * the ground (`ground`: the floor's height under it) pushed along the sun by its height. Returns false when the row
 * holds no model.
 */
export function drawThrown(out: DrawLists, cam: CameraView, row: number, q: Readonly<Quat>, scale: number, x: number, y: number, z: number, ground: number): boolean {
  const size = sizeOf(row);
  if (!size) return false;
  toTurn(q, turn);
  const across = Math.abs(Math.cos(turn.pitch));
  // As a capsule along its x: its lowest point is its radius down, and its length's share that points down.
  const centre = z + (Math.abs(Math.sin(turn.pitch)) * size.half + across * size.radius) * scale;
  // The model's origin: its centre (the middle of its length, on its axis) at (x, y, centre).
  rotate(q, size.mid, 0, 0, world);
  place.x = x - world.x * scale;
  place.y = y - world.y * scale;
  place.z = centre - world.z * scale;
  place.yaw = turn.yaw;
  place.pitch = turn.pitch;
  place.roll = turn.roll;
  place.scale = scale;
  place.anim2 = NO_ANIM2;
  place.baseX = x;
  place.baseY = y;
  // The fog of war judges it at its centre's height; no contact shadow of the model's own (the footprint is).
  place.floor = centre;
  place.shadow = 0;
  drawModel(out, cam, row, place, THROWN_ORDER.body);
  footprint(out, x, y, z, ground, turn.yaw, across, size.half * scale, size.radius * scale);
  return true;
}

/**
 * Its shadow on the ground under it (the grenade shader's shadow mode: a soft capsule `half` × `radius`, as long as
 * the body shows across the floor, `fore`), pushed along the sun by its height: softer and fainter the higher it flies.
 */
export function footprint(out: DrawLists, x: number, y: number, z: number, ground: number, heading: number, fore: number, half: number, radius: number): void {
  const sun = out.sky.sunDir;
  const h = Math.max(0, z - ground);
  const k = sun[2] > 0.05 ? h / sun[2] : 0;
  const quad = (Math.max(half, radius) + 0.05) * 1.4;
  P0[1] = 0;
  P0[2] = fore;
  P1[0] = half * (1 + h * 0.3);
  P1[1] = radius * (1 + h * 0.4);
  P1[2] = 0.55 / (1 + h * 1.5);
  out.entities.add("grenade", x - sun[0] * k, y - sun[1] * k, ground + 0.005, heading, quad, quad, THROWN_ORDER.shadow, P0, P1);
}
