import type { SimContext } from "../context";
import type { ProjectileEntity } from "../projectiles/projectile";
import { control } from "./control";
export function impact(ctx: SimContext, p: ProjectileEntity, targetId: number, x: number, y: number, z: number, out = p): boolean {
  if (!ctx.hooks.projectileImpact.size) return true;
  const q = control(ctx, "projectileImpact", { projectileId: p.id, targetId, x, y, z, vx: out.vx, vy: out.vy, vz: out.vz });
  if (!q) return false;
  out.vx = q.vx; out.vy = q.vy; out.vz = q.vz;
  return true;
}
