/**
 * A melee swing (PLAN §4): the knife's Fire slashes (45), its Alt stabs (65,
 * slower) — each a melee action. A swing strikes the nearest body within
 * reach (`reach` from the centre, plus the body's radius) inside a frontal
 * arc, unless a wall is in the way; with no body in reach it strikes a wall
 * in front, if one is that close. The blade swings level at the action's
 * `height` under the one line rule (sim/hitscan.ts `traceLine`): it passes
 * over crates, sandbags and low walls.
 */
import { angleDiff } from "../../core/math";
import type { SimContext } from "../context";
import { damageTarget } from "../damage";
import { traceLine, type Target } from "../hitscan";
import type { ActionBehaviour } from "./behaviours";
import { LAYER } from "../world/entity";
import { weaponId } from "./legacy";
import { targetsFor } from "./targets";
import { botPressOf } from "./trigger";
import type { ItemDef, MeleeAction } from "./types";
import { mountOf, type Wielder } from "./wielder";

/**
 * A blade: a swing whenever its button is down and the hands are ready (drawn,
 * the last swing over), then a cooldown of one swing at the action's rate —
 * carrying the last one's remainder while swings follow each other.
 */
export const meleeBehaviour: ActionBehaviour<MeleeAction> = {
  kind: "melee",
  onPress: false,
  use(ctx, w, _item, def, action, button) {
    const h = w.hands;
    if (!button.held || h.drawTimer > 0 || h.fireCooldown > 0) return false;
    swing(ctx, w, def, action);
    const interval = 60 / action.trigger.rpm;
    h.fireCooldown = interval + (button.cycling ? h.fireCooldown : 0);
    h.actionTimer = interval;
    h.sinceShot = 0;
    return true;
  },
  botPress: (action) => botPressOf(action.trigger),
};

/** The bodies in reach of a swing (the world's hash; reused). */
const near: number[] = [];

/** One swing of `action`. */
export function swing(ctx: SimContext, w: Wielder, def: ItemDef, action: MeleeAction): void {
  const aim = w.aim;
  const weapon = weaponId(def);
  ctx.emit("melee", { soldierId: w.id, heavy: action.heavy, angle: aim, ...mountOf(w) });
  let best: Target | null = null;
  let bestD = Infinity;
  for (const t of targetsFor(ctx, w, ctx.world.near(w.x, w.y, action.reach, LAYER.Body, near))) {
    const dx = t.x - w.x;
    const dy = t.y - w.y;
    const d = Math.hypot(dx, dy);
    if (d > action.reach + t.r || d >= bestD) continue;
    if (d > 1e-6) {
      if (Math.abs(angleDiff(aim, Math.atan2(dy, dx))) > action.arc) continue;
      if (traceLine(ctx.map, w.x, w.y, action.height, dx / d, dy / d, 0, Math.max(0, d - t.r))) continue;
    }
    best = t;
    bestD = d;
  }
  if (best) {
    const angle = bestD > 1e-6 ? Math.atan2(best.y - w.y, best.x - w.x) : aim;
    damageTarget(ctx, best, {
      attackerId: w.id,
      source: weapon,
      damage: action.damage,
      angle,
      x: best.x - Math.cos(angle) * best.r,
      y: best.y - Math.sin(angle) * best.r,
      z: action.height,
      distance: Math.max(0, bestD - best.r),
    });
    return;
  }
  const wall = traceLine(ctx.map, w.x, w.y, action.height, Math.cos(aim), Math.sin(aim), 0, action.reach);
  if (!wall) return;
  ctx.emit("impact", {
    soldierId: w.id,
    weapon,
    x: wall.x,
    y: wall.y,
    z: action.height,
    nx: wall.nx,
    ny: wall.ny,
    nz: 0,
    surface: wall.post?.surface ?? ctx.map.wallSurface(wall.tx, wall.ty),
    ricochet: false,
    ...mountOf(w),
  });
}
