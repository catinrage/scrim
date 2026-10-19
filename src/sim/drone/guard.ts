/** A nearby shield escort spends its own airframe energy to absorb one share of a direct blow. Shields do not stack. */
import * as smath from "../../core/smath";
import { DRONES } from "../content";
import type { SimContext } from "../context";
import { applyDamage } from "../damage/damage";
import type { DamageInfo } from "../damage/types";
import { clearLine } from "../los";
import type { Soldier } from "../state";
import { hostile } from "../teams/teams";
import { gone } from "../world/entity";
import { DRONE } from "./drone";
import { skyClear } from "./sky";
import type { DroneEntity } from "./types";

const BLOCKABLE = new Set(["bullet", "pellet", "explosive", "laser", "melee", "blade", "shock"]);
export function guardedBlow(ctx: SimContext, victim: Soldier, info: DamageInfo): DamageInfo {
  if (!victim.alive || !BLOCKABLE.has(info.type) || info.damage <= 0) return info;
  let chosen: DroneEntity | null = null, nearest = Infinity;
  for (const e of ctx.world.all(DRONE)) {
    const role = DRONES.get(e.def).escort;
    const owner = ctx.world.soldier(e.owner);
    if (!role?.shield || !owner?.alive || gone(e) || e.hp <= 0 || e.mode !== "fly" || hostile(ctx.state, { id: e.owner, team: e.team }, victim)) continue;
    const d = smath.hypot(e.x - victim.x, e.y - victim.y);
    if (d > role.range || d >= nearest || !clearLine(ctx.map, e.x, e.y, e.z, victim.x, victim.y, victim.lift + 1) || !skyClear(ctx.map, ctx.world.sightBlockers(), e.x, e.y, e.z, victim.x, victim.y, victim.lift + 1)) continue;
    chosen = e; nearest = d;
  }
  if (!chosen) return info;
  const amount = Math.min(chosen.hp, Math.floor(info.damage * DRONES.get(chosen.def).escort!.shield!));
  if (amount <= 0) return info;
  const spent = applyDamage(ctx, chosen.id, { ...info, damage: amount, type: "shock", x: chosen.x, y: chosen.y, z: chosen.z });
  const absorbed = Math.min(amount, spent);
  if (absorbed <= 0) return info;
  ctx.emit("shieldAbsorb", { droneId: chosen.id, soldierId: victim.id, damage: absorbed, angle: info.angle, x: victim.x, y: victim.y, z: victim.lift + 1 });
  return { ...info, damage: Math.max(0, info.damage - absorbed) };
}
