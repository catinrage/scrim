/** Adhesive projectiles use the bounce solver's exact first contact, then follow the body's local frame. */
import * as smath from "../../core/smath";
import type { SimContext, SimRead } from "../context";
import { TILES_ONLY, traceLine } from "../hitscan";
import type { KnownSoldier } from "../known";
import { tilesClear } from "../los";
import { throwHeight } from "../stance";
import { SOLDIER_RADIUS } from "../types";
import { solidShape } from "../world/blockers";
import { gone, LAYER } from "../world/entity";
import type { Contact } from "./motion-bounce";
import type { ProjectileEntity } from "./projectile";
import type { ProjectileDef } from "./types";

/** Height (m) a surface-stuck charge is placed at when standing on open floor. */
const STICK_Z = 1.0;
const blockerIds: number[] = [];

/** Closest point on a rotated 2D OBB centred at (cx, cy) turned by `angle` with half-extents (hl, hw) to point (px, py). */
function closestObb(
  px: number,
  py: number,
  cx: number,
  cy: number,
  angle: number,
  hl: number,
  hw: number,
): { x: number; y: number; nx: number; ny: number; dist: number } {
  const c = smath.cos(angle);
  const sn = smath.sin(angle);
  const dx = px - cx;
  const dy = py - cy;
  const lx = dx * c + dy * sn;
  const ly = -dx * sn + dy * c;
  let clx = Math.max(-hl, Math.min(hl, lx));
  let cly = Math.max(-hw, Math.min(hw, ly));
  let lnx = lx - clx;
  let lny = ly - cly;
  const outside = smath.hypot(lnx, lny);
  if (outside > 1e-6) {
    lnx /= outside;
    lny /= outside;
  } else {
    const ex = hl - Math.abs(lx);
    const ey = hw - Math.abs(ly);
    if (ex <= ey) {
      lnx = lx >= 0 ? 1 : -1;
      lny = 0;
      clx = lnx * hl;
    } else {
      lnx = 0;
      lny = ly >= 0 ? 1 : -1;
      cly = lny * hw;
    }
  }
  const wx = cx + clx * c - cly * sn;
  const wy = cy + clx * sn + cly * c;
  const nx = lnx * c - lny * sn;
  const ny = lnx * sn + lny * c;
  return { x: wx, y: wy, nx, ny, dist: smath.hypot(px - wx, py - wy) };
}

/**
 * Find the closest stickable surface within `reach` m of soldier `s`: vehicles, wrecks, solid object buildings,
 * map walls, map obstacle props, or another living soldier. Returns null when nothing is in reach.
 */
export function findStickContact(ctx: SimRead, s: Readonly<KnownSoldier>, reach: number): Contact | null {
  const map = ctx.map;
  const z0 = Math.min(throwHeight(s, STICK_Z), STICK_Z);
  let best: Contact | null = null;
  let bestScore = reach + 1e-6;
  const aimX = smath.cos(s.aim);
  const aimY = smath.sin(s.aim);

  const consider = (x: number, y: number, z: number, nx: number, ny: number, dist: number, targetId?: number): void => {
    if (dist > reach) return;
    const toX = x - s.x;
    const toY = y - s.y;
    const len = smath.hypot(toX, toY);
    const align = len > 1e-5 ? (toX * aimX + toY * aimY) / len : 1;
    // Must be facing toward the object (so standing beside/with back to cover while aiming into the room still throws).
    if (align < 0.35) return;
    const score = dist - align * 0.04;
    if (score >= bestScore) return;
    const checkX = x + nx * 0.03;
    const checkY = y + ny * 0.03;
    if (!tilesClear(map, s.x, s.y, checkX, checkY)) return;
    bestScore = score;
    best = { kind: "wall", x, y, z, nx, ny, nz: 0, speed: 0, surface: "stone", ...(targetId === undefined ? {} : { targetId }) };
  };

  // 1. Solid box blockers (vehicles, wrecks, solid object buildings — data-driven via EntityKindDef.body).
  for (const id of ctx.world.near(s.x, s.y, reach + 4, LAYER.Blocker, blockerIds)) {
    const e = ctx.world.get(id);
    if (!e) continue;
    const shape = solidShape(e);
    if (!shape) continue;
    const hit = closestObb(s.x, s.y, e.x, e.y, e.angle, shape.r, shape.hw);
    consider(hit.x, hit.y, Math.min(z0, Math.max(0.25, shape.z1 * 0.7)), hit.nx, hit.ny, hit.dist, e.id);
  }

  // 2. Map walls: trace along aim + 8 compass directions to find the nearest wall face.
  const wallRay = (dx: number, dy: number): void => {
    const hit = traceLine(map, s.x, s.y, z0, dx, dy, 0, reach, TILES_ONLY);
    if (!hit || hit.nz !== 0) return;
    consider(hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.t);
  };
  wallRay(aimX, aimY);
  const DIAG = 0.7071067811865476;
  wallRay(1, 0);
  wallRay(-1, 0);
  wallRay(0, 1);
  wallRay(0, -1);
  wallRay(DIAG, DIAG);
  wallRay(-DIAG, DIAG);
  wallRay(DIAG, -DIAG);
  wallRay(-DIAG, -DIAG);

  // 3. Map obstacle props (pillars, barrels, trunks, solid props).
  for (const o of map.obstacles) {
    const dx = s.x - o.x;
    const dy = s.y - o.y;
    const d = smath.hypot(dx, dy);
    const surfaceDist = Math.max(0, d - o.r);
    if (surfaceDist > reach) continue;
    const nx = d > 1e-5 ? dx / d : -aimX;
    const ny = d > 1e-5 ? dy / d : -aimY;
    consider(o.x + nx * o.r, o.y + ny * o.r, Math.min(z0, 0.8), nx, ny, surfaceDist);
  }

  // 4. Other living soldiers within arm's reach.
  for (const other of ctx.state.soldiers) {
    if (other.id === s.id || !other.alive || other.hidden) continue;
    const dx = s.x - other.x;
    const dy = s.y - other.y;
    const d = smath.hypot(dx, dy);
    const surfaceDist = Math.max(0, d - SOLDIER_RADIUS);
    if (surfaceDist > reach) continue;
    const nx = d > 1e-5 ? dx / d : -aimX;
    const ny = d > 1e-5 ? dy / d : -aimY;
    consider(other.x + nx * SOLDIER_RADIUS, other.y + ny * SOLDIER_RADIUS, z0, nx, ny, surfaceDist, other.id);
  }

  return best;
}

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
  if (Math.abs(contact.nz) < 0.5 && (contact.nx !== 0 || contact.ny !== 0)) {
    // Vertical surface (wall, vehicle flank, building, prop, body): `angle` is the outward normal yaw so the model sits flat facing outward.
    p.angle = smath.atan2(contact.ny, contact.nx);
    p.wallMount = true;
  } else {
    delete p.wallMount;
  }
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
    delete p.wallMount;
    p.resting = false;
    return;
  }
  const c = smath.cos(target.angle), sin = smath.sin(target.angle);
  p.x = target.x + at.x * c - at.y * sin;
  p.y = target.y + at.x * sin + at.y * c;
  p.z = target.z + at.z;
  p.angle = target.angle + at.angle;
}
