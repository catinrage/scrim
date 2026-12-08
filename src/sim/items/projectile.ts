/**
 * The projectile behaviour (a launcher's Fire: foundation §3.5, §3.6 — an
 * RPG, a grenade launcher, a mortar, later a tank's cannon): the trigger gate
 * (sim/items/trigger.ts), then a round. A round is the `shot` (muzzle flash,
 * sound, kick) and a projectile leaving the muzzle — the one its loaded
 * ammunition names (`AmmoDef.projectile`: 40 mm HE or smoke, mortar shells),
 * else its action's — along the aim through the cone and recoil of its
 * `Aimed` part, at its action's speed and pitch (sim/projectiles/launch.ts:
 * level, or solved to come down on the aim point), announced by `launch`.
 * What it does in flight and when it goes off is its projectile definition's.
 * The muzzle is pulled in by a wall in front of it, as a gun's is. A
 * recoilless tube's backblast follows the launch (sim/items/backblast.ts).
 */
import * as smath from "../../core/smath";
import { AMMO, PROJECTILES } from "../content";
import type { SimContext } from "../context";
import { traceLine } from "../hitscan";
import { aimedLaunch, launchProjectile } from "../projectiles/launch";
import { dispersionOffset } from "./dispersion";
import { fireBackblast } from "./backblast";
import type { ActionBehaviour } from "./behaviour-registry";
import type { ItemInstance } from "./inventory";
import { runSpeedOf } from "./scoped-speed";
import { afterShot, coneOf, shotDirections } from "./spread";
import { botPressOf, pullTrigger } from "./trigger";
import type { ItemDef, ProjectileAction } from "./types";
import { mountOf, type Wielder } from "./wielder";
import { spendRound } from "./reload";

/** Where a dispersed round's aim point moves to (reused). */
const spot = { x: 0, y: 0 };

/** Launchers: the trigger gate, then a round from the magazine in hand. */
export const projectileBehaviour: ActionBehaviour<ProjectileAction> = {
  kind: "projectile",
  onPress: false,
  use: (ctx, w, item, def, action, button) => item !== null && pullTrigger(ctx, w, item, def, action, button, fireProjectile),
  botPress: (action) => botPressOf(action.trigger),
};

/** Fire one round of `action` from `item` (the caller checked the trigger, timers and magazine). */
export function fireProjectile(ctx: SimContext, w: Wielder, def: ItemDef, action: ProjectileAction, item: ItemInstance): void {
  const h = w.hands;
  const z = w.muzzleZ;
  const shotIndex = h.shotCount++;
  const cone = coneOf(h, action, smath.hypot(w.vx, w.vy), runSpeedOf(def, h.scope), w.steady, w.aimDist);
  const { center, rays } = shotDirections(ctx.state.salt, w.jitterId, h, action, w.aim, shotIndex, cone);
  let aim = rays[0] ?? center;
  let dist = w.aimDist;
  // A round that lands somewhere round its aim point (a mortar's: sim/items/dispersion.ts), aimed there instead.
  if (action.dispersion) {
    const off = dispersionOffset(action.dispersion, w.aimDist, ctx.state.salt, w.jitterId, shotIndex, spot);
    const tx = w.x + smath.cos(aim) * w.aimDist + off.x;
    const ty = w.y + smath.sin(aim) * w.aimDist + off.y;
    aim = smath.atan2(ty - w.y, tx - w.x);
    dist = smath.hypot(tx - w.x, ty - w.y);
  }
  if (!spendRound(ctx.state.rules, item, ctx, w.id)) return;
  const flies = PROJECTILES.get(AMMO.find(item.ammo)?.projectile ?? action.projectile);
  const cx = smath.cos(aim);
  const cy = smath.sin(aim);
  const wall = traceLine(ctx.map, w.x, w.y, z, cx, cy, 0, w.reach);
  const muzzle = wall ? Math.max(0, wall.t - 0.02) : w.reach;
  const mx = w.x + cx * muzzle;
  const my = w.y + cy * muzzle;
  ctx.emit("shot", { soldierId: w.id, weapon: def.id, x: mx, y: my, z, angle: center, burst: h.burst, mag: item.mag, tracer: false, spread: cone, ...mountOf(w) });
  const v = aimedLaunch(ctx.map, flies, action.speed, action.pitch, { x: mx, y: my, z, aim, aimDist: Math.max(0, dist - muzzle), aimZ: w.aimZ });
  launchProjectile(ctx, { def: flies.id, item: def.id, owner: w.id, team: w.team, ...v, angle: aim, soldierId: w.id, mountId: w.mountId });
  // A recoilless tube blows its gas out of the back (sim/items/backblast.ts).
  if (action.backblast) fireBackblast(ctx, w, def, action.backblast, aim);
  afterShot(h, action);
}
