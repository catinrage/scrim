/**
 * Battle Royale bot brain (`BR_BRAIN`, id "br") (M17 / R6).
 *
 * - **Plane**: waits until `plane.progress >= drop.jumpAt`, then presses E to jump.
 * - **Glide**: steers smoothly toward its weighted POI drop target.
 * - **Landed**: runs `soldierThink(ctx, s, b, BR_PLAN)`:
 *   1. Rotates into the safe zone (or next safe zone when closing/tight) using HPA* on big maps.
 *   2. Scavenges nearby guns, armour, and healing pickups via spatial hash (`LAYER.Interact`).
 *   3. Fights visible enemies, crosses bridges or swims, and converges on the final circle so
 *      matches always play cleanly to a single survivor.
 *
 * Pure & deterministic: draws ONLY from `botRandom` (never `nextRandom`).
 */
import * as smath from "../../core/smath";
import { navigate } from "../bot-nav";
import { firm, loose, type BotPlan, type Errand } from "../bot-plan";
import { soldierThink, type Intent } from "../bots";
import type { BrainDef } from "../brain-registry";
import { BUTTON, idleCommand, type Command } from "../command";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { PICKUP, PICKUP_RADIUS, type PickupEntity } from "../drops";
import { investigate } from "../bot-senses";
import { botRandom } from "../random";
import type { BotBrain, Soldier } from "../state";
import { LAYER } from "../world/entity";
import { BR_BRAIN_ID, brStateOf, isAirborne } from "./types";

const lootNear: number[] = [];

/** True if soldier `s` currently carries any ranged firearm (primary, secondary, or heavy). */
function hasGun(s: Soldier): boolean {
  for (const it of s.items) {
    const def = ITEMS.find(it.def);
    if (!def) continue;
    if (def.category === "primary" || def.category === "secondary" || def.category === "heavy") return true;
  }
  return false;
}

/** True if soldier `s` has a primary or heavy firearm (not just a sidearm). */
function hasPrimary(s: Soldier): boolean {
  for (const it of s.items) {
    const def = ITEMS.find(it.def);
    if (def && (def.category === "primary" || def.category === "heavy")) return true;
  }
  return false;
}

/** Find the best nearby ground pickup within `reach` m using the world's spatial hash. */
function nearestUsefulLoot(ctx: SimContext, s: Soldier, reach: number): PickupEntity | null {
  const armed = hasGun(s);
  const prim = hasPrimary(s);
  const needArmour = s.armour < 40;
  let best: PickupEntity | null = null;
  let bestScore = -1;

  for (const id of ctx.world.near(s.x, s.y, reach, LAYER.Interact, lootNear)) {
    const e = ctx.world.get(id);
    if (!e || e.kind !== PICKUP.id) continue;
    const p = e as PickupEntity;
    if (p.z > 0.6) continue;
    const def = ITEMS.find(p.item.def);
    if (!def) continue;
    let priority = 0;
    if (!armed && (def.category === "primary" || def.category === "secondary" || def.category === "heavy")) priority = 100;
    else if (!prim && (def.category === "primary" || def.category === "heavy")) priority = 70;
    else if (needArmour && def.category === "armour") priority = 55;
    else if (s.hp < 75 && def.category === "consumable" && def.tags.includes("medical")) priority = 45;
    else continue;
    const d = smath.hypot(p.x - s.x, p.y - s.y);
    const score = priority - d * 1.8;
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
}

/** Pick a safe destination inside the active/next safe zone for bot rotation. */
function safeTarget(ctx: SimContext, s: Soldier, st: ReturnType<typeof brStateOf>): { x: number; y: number } {
  if (!st) return { x: ctx.map.w / 2, y: ctx.map.h / 2 };
  const z = st.zone;
  const cx = z.nextRadius > 0 ? z.nextX : z.x;
  const cy = z.nextRadius > 0 ? z.nextY : z.y;
  const r = Math.max(4, (z.nextRadius > 0 ? z.nextRadius : z.radius) * 0.55);
  // Deterministic personal offset per bot id + zone phase so 64 bots spread cleanly inside the circle.
  const ang = ((s.id * 2.39996 + z.phase * 1.1) % (Math.PI * 2));
  const frac = 0.25 + ((s.id * 17) % 10) * 0.065;
  const tx = Math.max(12, Math.min(ctx.map.w - 12, cx + smath.cos(ang) * r * frac));
  const ty = Math.max(12, Math.min(ctx.map.h - 12, cy + smath.sin(ang) * r * frac));
  return { x: tx, y: ty };
}

/** BR mode plan laid over `soldierThink`: urgent zone rotation, loot scavenging, and safe-zone patrol. */
export const BR_PLAN: BotPlan = {
  first(ctx, s, b, target) {
    const st = brStateOf(ctx.state);
    if (!st) return null;
    const z = st.zone;
    const distFromZone = smath.hypot(s.x - z.x, s.y - z.y);
    // Outside the shrinking zone (and not in immediate close-range gunfight): sprint straight back inside!
    if (distFromZone > Math.max(4, z.radius - 4) && (!target || smath.hypot(target.x - s.x, target.y - s.y) > 16)) {
      const dest = safeTarget(ctx, s, st);
      const step = navigate(ctx, s, b, dest.x, dest.y);
      const aim = step.mx !== 0 || step.my !== 0 ? smath.atan2(step.my, step.mx) : smath.atan2(dest.y - s.y, dest.x - s.x);
      return { move: { x: step.mx, y: step.my }, aim, aimDist: 16, fire: false, exact: aim, tolerance: 0, buttons: 0 };
    }
    // Unarmed and standing right over a weapon: grab it immediately even if an enemy is nearby!
    if (!hasGun(s)) {
      const gun = nearestUsefulLoot(ctx, s, PICKUP_RADIUS + 0.4);
      if (gun) {
        const aim = smath.atan2(gun.y - s.y, gun.x - s.x);
        return { move: { x: 0, y: 0 }, aim, aimDist: 2, fire: false, exact: aim, tolerance: 0, buttons: BUTTON.Use };
      }
    }
    return null;
  },

  errand(ctx, s, b): Errand | null {
    const st = brStateOf(ctx.state);
    if (!st) return null;
    const z = st.zone;

    const walkTo = (x: number, y: number, buttons = 0): Intent => {
      const step = navigate(ctx, s, b, x, y);
      const aim = step.mx !== 0 || step.my !== 0 ? smath.atan2(step.my, step.mx) : smath.atan2(y - s.y, x - s.x);
      return { move: { x: step.mx, y: step.my }, aim, aimDist: 16, fire: false, exact: aim, tolerance: 0, buttons };
    };

    // 1. If outside the next safe zone while shrinking or soon closing, rotate ahead of the ring.
    const distNext = smath.hypot(s.x - z.nextX, s.y - z.nextY);
    const mustRotate = z.nextRadius > 0 && distNext > Math.max(6, z.nextRadius - 6) && (z.stage === "shrink" || z.timer < 22);
    if (mustRotate) {
      const dest = safeTarget(ctx, s, st);
      return firm(walkTo(dest.x, dest.y));
    }

    // 2. Scavenge nearby useful loot if unarmed, lacking a primary, or low armour.
    const loot = nearestUsefulLoot(ctx, s, hasGun(s) ? 20 : 38);
    if (loot) {
      const d = smath.hypot(loot.x - s.x, loot.y - s.y);
      const intent = d <= PICKUP_RADIUS
        ? { move: { x: 0, y: 0 }, aim: smath.atan2(loot.y - s.y, loot.x - s.x), aimDist: 2, fire: false, exact: s.aim, tolerance: 0, buttons: BUTTON.Use }
        : walkTo(loot.x, loot.y);
      return !hasGun(s) ? firm(intent) : loose(intent);
    }

    // 3. Otherwise patrol/converge inside the safe zone so survivors meet and finish the match.
    const dest = safeTarget(ctx, s, st);
    if (smath.hypot(dest.x - s.x, dest.y - s.y) > 10) {
      return loose(walkTo(dest.x, dest.y));
    }
    // Short random roam around the safe area using botRandom.
    const ang = botRandom(ctx.state) * Math.PI * 2;
    const r = Math.min(28, Math.max(6, z.radius * 0.4));
    const rx = Math.max(12, Math.min(ctx.map.w - 12, z.x + smath.cos(ang) * r));
    const ry = Math.max(12, Math.min(ctx.map.h - 12, z.y + smath.sin(ang) * r));
    return loose(walkTo(rx, ry));
  },
};

function brThink(ctx: SimContext, s: Soldier, b: BotBrain): Command {
  const st = brStateOf(ctx.state);
  if (st && isAirborne(s)) {
    const drop = st.drops[String(s.id)];
    if (drop?.phase === "plane") {
      if (st.plane.progress >= drop.jumpAt) {
        return { ...idleCommand(s.aim), buttons: BUTTON.Use };
      }
      return idleCommand(st.plane.angle);
    }
    if (drop?.phase === "glide") {
      const dx = drop.targetX - s.x;
      const dy = drop.targetY - s.y;
      const d = smath.hypot(dx, dy);
      if (d > 2) {
        const aim = smath.atan2(dy, dx);
        return { ...idleCommand(aim), moveX: dx / d, moveY: dy / d };
      }
      return idleCommand(s.aim);
    }
  }
  return soldierThink(ctx, s, b, BR_PLAN);
}

/** The Battle Royale brain (BRAINS "br", sim/brains.ts). */
export const BR_BRAIN: BrainDef = {
  id: BR_BRAIN_ID,
  think: brThink,
  heard(_ctx, _s, b) {
    if (b.mode !== "engage") investigate(b);
  },
};
