/**
 * What a team's members wear and carry that their hands do not hold (a team
 * look's `wears`: client/looks/types.ts WornLook; Heist: the guard's torch,
 * his holstered sidearm, keys and cuffs, the thief's noise makers and head
 * torch): where each sits on a rig's pose, whether it shows now, and where
 * the wearer's flashlight shines from. The worn-kit system draws them
 * (client/systems/worn-kit.ts); the soldiers system asks for the light.
 *
 * A worn thing rides a joint of the pose (body space): the belt — the
 * pelvis, turned with the hips —, the head, or the off hand, turned with the
 * body's facing (or onto what the other hand works at: the pose's `offYaw`).
 * Its place is given in the world (the draw scale applied).
 */
import { ITEMS } from "../sim/content";
import { anchorsOf, lookOf, type ModelId, type WornLook } from "./looks";
import type { TeamLook } from "./looks/team-looks";
import type { Anchor } from "./rig/anchors";
import type { RigPose } from "./rig/body";
import { DRAW_SCALE } from "./rig/space";
import type { KnownSoldier } from "../sim/known";

/** Where a worn thing is drawn (world), and how it is turned. */
export interface WornPlace {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

/** What `wornNow` needs of a soldier: what it carries, and whether its light is on. */
type Wearer = Readonly<Pick<KnownSoldier, "items" | "flashlight">>;

/**
 * The model worn look `w` shows on `s` now, whose rig shows `shown` in its hands (null: nothing): an item's — one it
 * carries tagged so, enough of it left, and not the one in its hands — or the look's own while its light is as the
 * look says. Null: it does not show.
 */
export function wornNow(w: WornLook, s: Wearer, shown: string | null): ModelId | null {
  if (w.tag !== undefined) {
    for (const it of s.items) {
      const def = ITEMS.find(it.def);
      if (!def?.tags.includes(w.tag)) continue;
      // The one in the hands is not at the belt too (a stack: one of it is).
      // (How many are left of a stack is its bearer's to know: of anyone else's a client takes it for one.)
      const left = (it.count ?? 1) - (it.def === shown ? 1 : 0);
      if (left < (w.nth ?? 1)) return null;
      return lookOf(it.def)?.model ?? null;
    }
    return null;
  }
  if (w.model === undefined) return null;
  return w.lit === undefined || w.lit === s.flashlight ? w.model : null;
}

/** Does `s` carry anything that rides its body out of the hands by its own look (`ItemLook.worn`: binoculars on their strap)? */
export function carriesWorn(s: Readonly<Pick<KnownSoldier, "items">>): boolean {
  for (const it of s.items) if (lookOf(it.def)?.worn) return true;
  return false;
}

/** The joint `w` rides on `pose` (body space): its origin into `out`, and the way it faces (returned, rad). */
function joint(w: WornLook, pose: RigPose, out: { x: number; y: number; z: number }): number {
  const j = w.on === "belt" ? pose.pelvis : w.on === "head" ? pose.head : pose.handL;
  out.x = j.x;
  out.y = j.y;
  out.z = j.z;
  return w.on === "belt" ? pose.hipYaw : w.on === "head" ? pose.headYaw : (pose.offYaw ?? pose.aim);
}

const at = { x: 0, y: 0, z: 0 };

/** Where worn look `w` sits on `pose` (world, into `out`). */
export function wornPlace(w: WornLook, pose: RigPose, out: WornPlace): WornPlace {
  const yaw = joint(w, pose, at);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out.x = (at.x + c * w.at.x - s * w.at.y) * DRAW_SCALE.xy;
  out.y = (at.y + s * w.at.x + c * w.at.y) * DRAW_SCALE.xy;
  out.z = (at.z + w.at.z) * DRAW_SCALE.z;
  out.yaw = yaw + (w.yaw ?? 0);
  out.pitch = w.pitch ?? 0;
  out.roll = w.roll ?? 0;
  return out;
}

const where: WornPlace = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };

/**
 * Where `s`'s flashlight shines from when its team look wears its light (a torch in the off hand, a head torch):
 * the worn light that shows now — at its model's muzzle (its lens), or at its own place without a model —, pointing
 * the way it faces (level: a light's cone is told by its direction on the floor). Into `out`; false: the look wears
 * no light now (the light is the weapon's, as ever).
 */
export function wornLight(look: TeamLook | null, s: Wearer, pose: RigPose, out: Anchor): boolean {
  if (!look?.wears) return false;
  for (const w of look.wears) {
    if (!w.light) continue;
    const model = w.model === undefined ? undefined : wornNow(w, s, pose.weapon.id);
    if (model === null) continue;
    wornPlace(w, pose, where);
    const lens = model === undefined ? 0 : (anchorsOf(model)?.muzzle ?? 0) * (w.scale ?? 1) * DRAW_SCALE.xy;
    out.dirX = Math.cos(where.yaw);
    out.dirY = Math.sin(where.yaw);
    out.dirZ = 0;
    out.x = where.x + out.dirX * lens;
    out.y = where.y + out.dirY * lens;
    out.z = where.z;
    return true;
  }
  return false;
}
