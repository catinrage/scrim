/**
 * Where a riot shield is drawn, and the marks on its plate (client/systems/
 * shields.ts draws them; the models are client/looks/melee/shield-model.ts).
 *
 * **Where**: its model's frame (the grip at the origin, x out of its face,
 * y to the bearer's right, z up) placed in the world — in hand on the off hand
 * (the rig's `handL`, rig/shield-arm.ts), facing the aim turned by its stance
 * (the rig's `shieldTurn`: up in front, or aside at the left flank); slung on
 * the back, facing behind; eased between the two by the rig's `shield`; lying
 * on its back by a fallen bearer. Body space to the world by the soldiers'
 * draw scale (rig/space.ts), as the model shader draws it (scale −1).
 *
 * **Marks**: each blow the plate takes (the sim's `block`) leaves one where
 * it struck, kept in the plate's own frame — across its width (the angle the
 * blow met the sim's plate at, off the way the plate faces) and up its height
 * — so it moves with the shield: a round's splat, a heavy blow's star crack
 * (its look's `marks`). Up to MAX_MARKS a shield; the oldest goes first. A
 * mark lies on the face of the panel it is on (the centre one, or a side one
 * bent back).
 */
import type { SimEventMap } from "../../sim/events";
import { SHIELD_PLATE } from "../looks/melee/shield-model";
import type { RigPose } from "../rig/body";
import { DRAW_SCALE } from "../rig/space";

/** Marks a shield keeps at most. */
export const MAX_MARKS = 28;
/** A blow this heavy (points the plate took) cracks it; lighter ones splat. */
export const CRACK_AT = 40;

/** A mark on the plate: across its width (y) and up its height (z), model m; its model's index in the look's `marks`, its turn. */
export interface Mark {
  y: number;
  z: number;
  kind: number;
  turn: number;
  size: number;
}

/** A shield's place in the world this frame: its model's origin (world) and yaw, pitch, and how its face lies. */
export interface ShieldPlace {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

/** Where the slung shield rides (body space, the chest's frame): behind the chest, facing back. */
const SLUNG = { back: -0.23, down: -0.06, right: 0.02 } as const;
/**
 * How far a raised shield leans back (rad: its top toward its bearer, its foot out in front) — the braced stance, and
 * what lets the camera overhead see its face (the viewport, the stencil, the marks), where an upright plate would show
 * only its top edge.
 */
export const SHIELD_LEAN = 0.34;

/** Where shield of `pose` (its rig's) is now: up at the off hand, slung, or between (`pose.shield`). Into `out`. */
export function shieldPlace(pose: RigPose, out: ShieldPlace): ShieldPlace {
  const up = Math.max(0, Math.min(1, pose.shield ?? 0));
  const facing = Math.atan2(pose.chestForward.y, pose.chestForward.x);
  // Slung: behind the chest (body space), its face out behind.
  const bx = pose.chest.x + Math.cos(facing) * SLUNG.back - Math.sin(facing) * SLUNG.right;
  const by = pose.chest.y + Math.sin(facing) * SLUNG.back + Math.cos(facing) * SLUNG.right;
  const bz = pose.chest.z + SLUNG.down;
  const hx = pose.handL.x;
  const hy = pose.handL.y;
  const hz = pose.handL.z;
  out.x = (bx + (hx - bx) * up) * DRAW_SCALE.xy;
  out.y = (by + (hy - by) * up) * DRAW_SCALE.xy;
  out.z = (bz + (hz - bz) * up) * DRAW_SCALE.z;
  // From facing back (slung) round to the aim, turned by its stance: the shorter way round, by the ease.
  const back = facing + Math.PI;
  let d = pose.aim + (pose.shieldTurn ?? 0) - back;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  out.yaw = back + d * up;
  out.pitch = SHIELD_LEAN * up;
  return out;
}

/** A point of the shield's model frame (x out, y right, z up: body space) in the world, placed at `p`. Into `out`. */
export function onShield(p: ShieldPlace, mx: number, my: number, mz: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  // Its lean first (about its y: x up by the pitch), then its yaw.
  const cp = Math.cos(p.pitch);
  const sp = Math.sin(p.pitch);
  const fx = mx * cp - mz * sp;
  const fz = mx * sp + mz * cp;
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  out.x = p.x + (c * fx - s * my) * DRAW_SCALE.xy;
  out.y = p.y + (s * fx + c * my) * DRAW_SCALE.xy;
  out.z = p.z + fz * DRAW_SCALE.z;
  return out;
}

/** The plate's face at `y` across it (model frame): how far out (x) and which way it faces (its panel's turn). */
export function faceAt(y: number): { x: number; turn: number } {
  const face = SHIELD_PLATE.x + SHIELD_PLATE.t;
  const edge = SHIELD_PLATE.centre;
  const a = Math.abs(y);
  if (a <= edge) return { x: face, turn: 0 };
  // Along the bent side panel from its hinge.
  const along = (a - edge) / Math.cos(SHIELD_PLATE.bend);
  return { x: face - along * Math.sin(SHIELD_PLATE.bend), turn: Math.sign(y) * SHIELD_PLATE.bend };
}

/** The plate's half width across (model frame, m), and its bottom and top (up from the grip). */
const HALF_WIDTH = SHIELD_PLATE.centre + 2 * SHIELD_PLATE.side * Math.cos(SHIELD_PLATE.bend) - 0.012;
const BOTTOM = SHIELD_PLATE.z - SHIELD_PLATE.half + 0.03;
const TOP = SHIELD_PLATE.z + SHIELD_PLATE.half - 0.03;

/**
 * The mark block `e` leaves on the shield placed at `at` on its bearer at (x, y) (world), and a seed for its turn:
 * across the plate where the blow met the sim's arc (off the way the plate faces, at the distance it met it), up it
 * at the blow's height.
 */
export function markOf(e: SimEventMap["block"], at: ShieldPlace, x: number, y: number, seed: number): Mark {
  const ax = e.x - x;
  const ay = e.y - y;
  const off = Math.atan2(ay, ax) - at.yaw;
  const across = (Math.sin(off) * Math.hypot(ax, ay)) / DRAW_SCALE.xy;
  const up = (e.z - at.z) / DRAW_SCALE.z;
  const crack = e.damage >= CRACK_AT || e.damageType === "blade" || e.damageType === "melee";
  const pellet = e.damageType === "pellet";
  return {
    y: Math.max(-HALF_WIDTH, Math.min(HALF_WIDTH, across)),
    z: Math.max(BOTTOM, Math.min(TOP, up)),
    kind: crack ? 1 : 0,
    turn: seed * Math.PI * 2,
    size: 1.35 * (pellet ? 0.65 : crack ? 1 + Math.min(0.6, (e.damage - CRACK_AT) / 120) : 0.85 + Math.min(0.3, e.damage / 150)),
  };
}

/** Keep `m` on shield `marks` (the oldest goes past MAX_MARKS). */
export function addMark(marks: Mark[], m: Mark): void {
  marks.push(m);
  if (marks.length > MAX_MARKS) marks.shift();
}
