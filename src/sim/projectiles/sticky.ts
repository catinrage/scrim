/** Adhesive projectiles use the bounce solver's exact first contact, then follow the body's local frame. */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { gone } from "../world/entity";
import type { Contact } from "./motion-bounce";
import type { ProjectileEntity } from "./projectile";
import type { ProjectileDef } from "./types";

interface Frame { id: number; x: number; y: number; z: number; angle: number; life?: number }
function frame(ctx: SimContext, id: number, corpse = false): Frame | null {
  const s = ctx.world.soldier(id);
  if (s) {
    const f = s.fell;
    return corpse ? f && !f.raised && !f.consumed ? { id, x: f.x, y: f.y, z: 0, angle: f.angle, life: f.life } : null
      : { id, x: s.x, y: s.y, z: s.lift, angle: s.aim, life: s.deaths };
  }
  const e = ctx.world.get(id);
  return e && !gone(e) ? { id, x: e.x, y: e.y, z: e.z, angle: e.angle } : null;
}

export function stick(ctx: SimContext, p: ProjectileEntity, def: ProjectileDef, contact: Contact): void {
  p.x = contact.x + contact.nx * (def.radius + 0.002);
  p.y = contact.y + contact.ny * (def.radius + 0.002);
  p.z = contact.z + (contact.nz < 0 ? -0.002 : 0);
  p.vx = p.vy = p.vz = p.spinRate = 0;
  p.resting = true;
  const target = contact.targetId === undefined ? null : frame(ctx, contact.targetId, contact.corpse);
  if (!target) {
    p.attachment = { target: -1, x: p.x, y: p.y, z: p.z, angle: p.angle };
    return;
  }
  attach(p, target, contact.corpse);
}

function attach(p: ProjectileEntity, target: Frame, corpse = false): void {
  const c = smath.cos(target.angle), sin = smath.sin(target.angle);
  const dx = p.x - target.x, dy = p.y - target.y;
  p.attachment = { target: target.id, x: dx * c + dy * sin, y: -dx * sin + dy * c, z: p.z - target.z, angle: p.angle - target.angle,
    ...(target.life === undefined ? {} : { life: target.life }), ...(corpse ? { corpse: true } : {}) };
}

export function followAttachment(ctx: SimContext, p: ProjectileEntity): void {
  let at = p.attachment;
  if (!at || at.target < 0) return;
  const s = ctx.world.soldier(at.target);
  // A living body that falls leaves the charge on that corpse, never on its next life.
  if (s && !s.alive && !at.corpse && s.deaths !== at.life) {
    const remains = frame(ctx, s.id, true);
    if (remains) { attach(p, remains, true); at = p.attachment!; }
  }
  const target = frame(ctx, at.target, at.corpse);
  if (!target || (at.life !== undefined && target.life !== at.life)) {
    delete p.attachment;
    p.resting = false;
    return;
  }
  const c = smath.cos(target.angle), sin = smath.sin(target.angle);
  p.x = target.x + at.x * c - at.y * sin;
  p.y = target.y + at.x * sin + at.y * c;
  p.z = target.z + at.z;
  p.angle = target.angle + at.angle;
}
