/**
 * What flies with a look of its own (PROJECTILE_LOOKS, client/looks: a
 * rocket, a 40 mm round) drawn in flight: its model pointing along its flight
 * — turned to its heading, pitched with its climb or dive —, turning about its
 * axis at its look's spin, larger than life by its look's scale and centred on
 * the sim's point (a swept projectile's position is its centre); before its
 * look's `folded.until` seconds of flight, its folded model (a rocket's fins
 * still flat along its boom). Its footprint is cast along the sun
 * (renderers/thrown.ts). A dud — it struck unarmed and tumbles on as a bounce
 * body — is drawn as a thrown thing is, with the same model.
 */
import type { CameraView } from "../../render/frame";
import { modelBounds } from "../../render/model-atlas";
import type { ProjectileEntity } from "../../sim/projectiles/projectile";
import type { DrawLists } from "../frame-builder";
import type { Pose } from "../interpolate";
import { modelAt, modelRow } from "../looks/models";
import { NO_ANIM2, drawModel, placeOf } from "../looks/model-draw";
import type { ProjectileLook } from "../looks/types";
import { fromTurn, quat, rotate } from "./orient";
import { footprint, THROWN_ORDER } from "./thrown";
import type { Known } from "../../sim/known";

/** m/s: slower than this its heading is kept from the pose (it has all but stopped). */
const HEADING_SPEED = 0.5;
/** Its roll's own phase, from its id (rockets out of one tube never turn in step). */
const GOLDEN = 2.399963229728653;

/** The atlas row of the model `look` shows `age` s into its flight (its folded one first, when it has one). */
export function flyingRow(look: ProjectileLook, age: number): number {
  return modelRow(look.folded && age < look.folded.until ? look.folded.model : look.model);
}

interface Size {
  mid: number;
  half: number;
  radius: number;
}
const sizes = new Map<number, Size>();

function sizeOf(row: number): Size | null {
  let s = sizes.get(row);
  if (!s) {
    const m = modelAt(row);
    if (!m) return null;
    const b = modelBounds(m);
    s = { mid: (b.min[0] + b.max[0]) / 2, half: (b.max[0] - b.min[0]) / 2, radius: Math.max(-b.min[1], b.max[1], -b.min[2], b.max[2], 1e-3) };
    sizes.set(row, s);
  }
  return s;
}

const place = placeOf();
const q = quat();
const off = { x: 0, y: 0, z: 0 };

/** Draw `p` in flight at its interpolated `pose` with its look: its model along its flight, and its footprint on `ground`. */
export function drawFlying(out: DrawLists, cam: CameraView, p: Known<ProjectileEntity>, look: ProjectileLook, pose: Pose, ground: number): void {
  const row = flyingRow(look, p.age);
  const size = sizeOf(row);
  if (!size) return;
  const level = Math.hypot(p.vx, p.vy);
  const yaw = level > HEADING_SPEED ? Math.atan2(p.vy, p.vx) : pose.angle;
  const pitch = level > HEADING_SPEED || Math.abs(p.vz) > HEADING_SPEED ? Math.atan2(p.vz, level) : 0;
  const roll = (p.id * GOLDEN + p.age * look.spin) % (Math.PI * 2);
  fromTurn(yaw, pitch, roll, q);
  const k = look.scale;
  // The middle of its length on the sim's point.
  rotate(q, size.mid, 0, 0, off);
  place.x = pose.x - off.x * k;
  place.y = pose.y - off.y * k;
  place.z = pose.z - off.z * k;
  place.yaw = yaw;
  place.pitch = pitch;
  place.roll = roll;
  place.scale = k;
  place.anim2 = NO_ANIM2;
  place.baseX = pose.x;
  place.baseY = pose.y;
  place.floor = pose.z;
  place.shadow = 0;
  drawModel(out, cam, row, place, THROWN_ORDER.body);
  const fore = Math.cos(pitch);
  footprint(out, pose.x, pose.y, Math.max(ground, pose.z - size.radius * k), ground, yaw, fore, size.half * k, size.radius * k);
}

/** How far behind its centre a projectile with look `look` ends, as drawn (m): its motor's tail. */
export function flyingTail(look: ProjectileLook): number {
  const size = sizeOf(modelRow(look.model));
  return size ? size.half * look.scale : 0;
}
