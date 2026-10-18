/** Autonomous flight and support. Every target goes through device perception and the sky's roof test. */
import * as smath from "../../core/smath";
import { gunWielder, stepGun } from "../build/sentry-gun";
import { ITEMS } from "../content";
import { canReload, startReload } from "../items/reload";
import type { SimContext } from "../context";
import { heal } from "../damage/heal";
import { applyStatus } from "../damage/status";
import { viewerFoes, viewerSeesPoint, type Viewer } from "../perception/viewer";
import { chestHeight } from "../stance";
import type { Soldier } from "../state";
import { hpMax } from "../scripts/tune";
import { hostile } from "../teams/teams";
import { isFrozen } from "../teams/modes";
import { TICK_DT } from "../types";
import { flyMotion, CLEAR_HEIGHT } from "./flight";
import { setDown } from "./set-down";
import { skyClear } from "./sky";
import type { DroneDef, DroneEntity } from "./types";

const foes: Soldier[] = [];
const clamp = (v: number): number => Math.max(-1, Math.min(1, v));

export function escortStep(ctx: SimContext, e: DroneEntity, def: DroneDef): void {
  const role = def.escort!;
  const owner = ctx.state.soldiers.find(s => s.id === e.owner);
  if (!owner?.alive || owner.team !== e.team) { setDown(ctx, e, "lost"); return; }
  e.timer += TICK_DT;
  if (e.mode === "launch" && e.timer < def.spinUp) return;
  const side = e.id % 2 === 0 ? 1 : -1;
  const angle = owner.aim + side * 0.65;
  const x = owner.x - smath.cos(angle) * role.offset;
  const y = owner.y - smath.sin(angle) * role.offset;
  e.stickX = e.z > CLEAR_HEIGHT ? clamp((x - e.x) * 2 / def.speed) : 0;
  e.stickY = e.z > CLEAR_HEIGHT ? clamp((y - e.y) * 2 / def.speed) : 0;
  e.alt = def.cruise + owner.lift;
  if (def.mounts.length === 0) e.face = owner.aim;
  flyMotion(ctx.map, e, def);
  if (e.z < e.alt - 0.25) return;
  e.mode = "fly";
  if (isFrozen(ctx)) return;
  const eye: Viewer = { x: e.x, y: e.y, z: e.z, facing: e.angle, arc: Math.PI, range: role.range, owner: owner.id, team: e.team };
  const clear = (s: Soldier): boolean => skyClear(ctx.map, ctx.world.sightBlockers(), e.x, e.y, e.z, s.x, s.y, s.lift + chestHeight(s));
  const seen = viewerFoes(ctx, eye, foes).filter(clear);
  let target: Soldier | null = null;
  let nearest = Infinity;
  for (const s of seen) {
    const d = smath.hypot(s.x - e.x, s.y - e.y);
    if (d < nearest) { target = s; nearest = d; }
  }
  if (def.mounts.length > 0) {
    const mount = e.mounts[0]!;
    if (target) {
      mount.yaw = smath.atan2(target.y - e.y, target.x - e.x);
      mount.aimDist = nearest;
      e.face = mount.yaw;
    } else e.face = owner.aim;
    const gun = ITEMS.get(mount.item.def);
    if (mount.item.mag <= 0 && mount.reloadStage === "idle" && canReload(mount.item, gun.ammo, ctx.state.rules)) startReload(ctx, gunWielder(e, def.mounts[0]!, 0, null), gun, mount.item);
    stepGun(ctx, e, def.mounts[0]!, 0, target !== null, target ? target.lift + chestHeight(target) : null);
  }
  e.spotIn -= TICK_DT;
  if (e.spotIn > 0) return;
  e.spotIn = 0.5;
  if (role.scout) for (const s of seen) applyStatus(ctx, s, "spotted", 1, { source: role.kit, by: owner.id, hold: 1.2, fromX: e.x, fromY: e.y });
  if (!role.heal) return;
  let patient: Soldier | null = null;
  let missing = 0;
  for (const s of ctx.state.soldiers) {
    if (!s.alive || s.hidden || hostile(ctx.state, owner, s) || s.hp >= hpMax(s) || !viewerSeesPoint(ctx, eye, s.x, s.y, s.lift + chestHeight(s)) || !clear(s)) continue;
    if (hpMax(s) - s.hp > missing) { patient = s; missing = hpMax(s) - s.hp; }
  }
  if (patient) heal(ctx, patient.id, role.heal, role.kit);
}
